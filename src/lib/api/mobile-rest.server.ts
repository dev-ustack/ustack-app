/**
 * Mobile REST API — /api/mobile/* handler
 * Same business logic as the TanStack server functions, exposed as standard
 * JSON endpoints so the native mobile app can share the same database.
 */

import { query, queryOne, execute } from "../db/index.server";
import { generateOtp, signAccessToken, signRefreshToken, verifyToken } from "../auth.server";
import { sendOtpEmail } from "./resend.server";
import { createLightningInvoice, getLightningInvoiceStatus } from "./blink.server";
import { requestPayment, getLipilaStatus } from "./lipila.server";
import { settleMobileMoneyDeposit } from "./mobile-money-reconciliation.server";
import { hashPin, verifyPinHash, signTxAuthToken } from "../security.server";
import { HODL_COMMITMENT_MONTHS, addHodlCommitmentMonths } from "../hodl-penalty";
import { withdrawFromVaultAtomic } from "./vault-withdrawal.server";
import {
  getScheduledContributions,
  markScheduledContributionCompleted,
  markScheduledContributionFailed,
  skipScheduledContribution,
  validateScheduledContribution,
} from "./stack-contributions.server";
import {
  getNextStackContributionDate,
  type StackContributionFrequency,
} from "../stack-schedule";
import { acknowledgePriceShieldAlert, recordPriceShieldUserAction } from "./price-shield.server";
import { isBtcPriceStale } from "../price-shield-math";

// ── helpers ───────────────────────────────────────────────────────────────────

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

function err(message: string, status = 400) {
  return json({ error: message }, status);
}

async function getPayload(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  return verifyToken(token) as Promise<{ sub: string; username: string; email: string } | null>;
}

async function bodyJson(request: Request): Promise<Record<string, unknown>> {
  try { return await request.json(); } catch { return {}; }
}

// Inline wallet helpers (avoid importing createServerFn-wrapped functions)
async function creditWallet(userId: string, amountSats: number) {
  await execute(
    `UPDATE wallets SET available_sats=available_sats+$1, updated_at=NOW() WHERE user_id=$2`,
    [amountSats, userId]
  );
}

async function creditVault(userId: string, vaultId: string, amountSats: number) {
  await execute(
    `UPDATE wallets SET vault_sats=vault_sats+$1, updated_at=NOW() WHERE user_id=$2`,
    [amountSats, userId]
  );
  await execute(
    `UPDATE vaults SET current_sats=current_sats+$1, last_deposit_at=NOW(), updated_at=NOW() WHERE id=$2`,
    [amountSats, vaultId]
  );
}

function timeAgo(date: Date): string {
  const s = Math.floor((Date.now() - date.getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24); if (d < 7) return `${d}d ago`;
  return date.toLocaleDateString();
}

function normalizeVault(v: Record<string, unknown>) {
  const nowMs = Date.now();
  const lockedMs = v.locked_until ? new Date(v.locked_until as string).getTime() : 0;
  const createdMs = v.created_at ? new Date(v.created_at as string).getTime() : nowMs;
  const lockDurationMs = lockedMs > 0 ? lockedMs - createdMs : 0;
  return {
    id: v.id, name: v.name, type: v.vault_type, emoji: v.emoji, accent: v.accent,
    goalSats: Number(v.goal_sats), currentSats: Number(v.current_sats),
    goalFiat: Number(v.goal_fiat ?? 0), currency: v.currency,
    daysRemaining: lockedMs > nowMs ? Math.ceil((lockedMs - nowMs) / 86400000) : 0,
    daysSinceCreated: Math.floor((nowMs - createdMs) / 86400000),
    streakDays: Number(v.streak_days),
    lockProgressPct: lockDurationMs > 0 ? Math.min((nowMs - createdMs) / lockDurationMs, 1) : 0,
    locked: !!v.locked_until && new Date(v.locked_until as string) > new Date(),
     lockedUntil: v.locked_until, commitmentMonths: v.commitment_months == null ? null : Number(v.commitment_months),
     penaltyPct: v.withdrawal_penalty_pct,
      goalDescription: String(v.goal_description ?? ''),
      contributionFrequency: (v.contribution_frequency ?? null) as StackContributionFrequency | null,
      scheduledContributionAmountSats: v.scheduled_contribution_amount_sats == null
        ? null
        : Number(v.scheduled_contribution_amount_sats),
      scheduledContributionDay: v.scheduled_contribution_day == null
        ? null
        : Number(v.scheduled_contribution_day),
      priceShieldEnabled: Boolean(v.price_shield_enabled),
      contributionRemindersEnabled: Boolean(v.contribution_reminders_enabled),
      nextContributionDate: v.contribution_frequency
        ? getNextStackContributionDate(
            new Date(),
            v.contribution_frequency as StackContributionFrequency,
            v.scheduled_contribution_day == null ? null : Number(v.scheduled_contribution_day),
          )
        : null,
    status: v.status, createdAt: v.created_at,
  };
}

function validateMobileStackSchedule(
  vaultType: string,
  frequency?: StackContributionFrequency,
  amountSats?: number,
  scheduledDay?: number,
  remindersEnabled?: boolean,
) {
  if (vaultType !== "stack") return;
  const hasSchedule = frequency != null || amountSats != null || scheduledDay != null || remindersEnabled === true;
  if (!hasSchedule) return;
  if (!frequency || !Number.isInteger(amountSats) || Number(amountSats) <= 0) {
    throw new Error("Choose a contribution frequency and positive whole-sat amount");
  }
  if (frequency === "weekly" && (scheduledDay == null || scheduledDay < 0 || scheduledDay > 6)) {
    throw new Error("Choose a valid weekday for weekly contributions");
  }
  if (frequency === "monthly" && (scheduledDay == null || scheduledDay < 1 || scheduledDay > 31)) {
    throw new Error("Choose a day from 1 to 31 for monthly contributions");
  }
  if (frequency === "daily" && scheduledDay != null) {
    throw new Error("Daily contributions do not use a scheduled day");
  }
}

// ── main handler ──────────────────────────────────────────────────────────────

export async function handleMobileApi(request: Request, pathname: string): Promise<Response> {
  // Handle CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
      },
    });
  }

  const method = request.method;
  const path = pathname.replace(/^\/api\/mobile/, "") || "/";

  try {
    // ── Auth ────────────────────────────────────────────────────────────────────

    if (path === "/auth/otp/request" && method === "POST") {
      const { email: rawEmail } = await bodyJson(request) as { email?: string };
      const email = rawEmail?.trim().toLowerCase();
      if (!email) return err("Email required");

      await execute(`DELETE FROM otp_codes WHERE expires_at < NOW() OR used = true`, []);
      const recent = await query<{ count: string }>(
        `SELECT COUNT(*) FROM otp_codes WHERE email=$1 AND created_at > NOW() - INTERVAL '1 hour'`, [email]
      );
      if (parseInt(recent[0].count) >= 5) return err("Too many requests. Try again in an hour.");
      await execute(`DELETE FROM otp_codes WHERE email=$1`, [email]);

      const code = generateOtp();
      await execute(`INSERT INTO otp_codes(email, code, expires_at) VALUES($1,$2,NOW()+INTERVAL '5 minutes')`, [email, code]);
      await sendOtpEmail(email, code);

      const existing = await queryOne(`SELECT id FROM users WHERE email=$1`, [email]);
      return json({ sent: true, isNewUser: !existing });
    }

    if (path === "/auth/otp/verify" && method === "POST") {
      const { email: rawEmail, code, username: rawUsername } = await bodyJson(request) as { email?: string; code?: string; username?: string };
      const email = rawEmail?.trim().toLowerCase();
      const username = rawUsername?.trim();
      if (!email || !code) return err("Email and code required");

      const otp = await queryOne<{ code: string }>(
        `SELECT code FROM otp_codes WHERE email=$1 AND used=false AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`, [email]
      );
      if (!otp || otp.code !== code) return err("Invalid or expired code", 401);
      await execute(`DELETE FROM otp_codes WHERE email=$1`, [email]);

      let user = await queryOne<{ id: string; username: string; email: string }>(
        `SELECT id, username, email FROM users WHERE email=$1`, [email]
      );

      if (!user) {
        if (!username) return err("Username required for new account");
        if (await queryOne(`SELECT id FROM users WHERE username=$1`, [username])) return err("Username already taken");
        user = await queryOne<{ id: string; username: string; email: string }>(
          `INSERT INTO users(username, email) VALUES($1,$2) RETURNING id,username,email`, [username, email]
        );
        await execute(`INSERT INTO wallets(user_id) VALUES($1)`, [user!.id]);
        await execute(
          `INSERT INTO profiles(user_id, display_name, avatar_initials) VALUES($1,$2,$3)`,
          [user!.id, username, username.slice(0, 2).toUpperCase()]
        );
        await execute(`INSERT INTO price_protection(user_id) VALUES($1)`, [user!.id]);
      }

      const accessToken = await signAccessToken({ sub: user!.id, username: user!.username, email: user!.email });
      const refreshToken = await signRefreshToken(user!.id);
      await execute(
        `INSERT INTO sessions(user_id,refresh_token,expires_at) VALUES($1,$2,NOW()+INTERVAL '30 days')`,
        [user!.id, refreshToken]
      );
      return json({ accessToken, refreshToken, user: { id: user!.id, username: user!.username, email: user!.email } });
    }

    if (path === "/auth/refresh" && method === "POST") {
      const { refreshToken } = await bodyJson(request) as { refreshToken?: string };
      if (!refreshToken) return err("refreshToken required");
      const session = await queryOne<{ user_id: string }>(
        `SELECT user_id FROM sessions WHERE refresh_token=$1 AND expires_at > NOW()`, [refreshToken]
      );
      if (!session) return err("Invalid or expired session", 401);
      const user = await queryOne<{ id: string; username: string; email: string }>(
        `SELECT id,username,email FROM users WHERE id=$1`, [session.user_id]
      );
      if (!user) return err("User not found", 404);
      const accessToken = await signAccessToken({ sub: user.id, username: user.username, email: user.email });
      return json({ accessToken });
    }

    if (path === "/auth/me" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const user = await queryOne<{ id: string; username: string; email: string }>(
        `SELECT id,username,email FROM users WHERE id=$1`, [payload.sub]
      );
      if (!user) return err("User not found", 404);
      const profile = await queryOne(
        `SELECT display_name,avatar_initials,avatar_color,profile_picture_url,biometric_enabled FROM profiles WHERE user_id=$1`,
        [user.id]
      );
      return json({ user, profile });
    }

    if (path === "/auth/logout" && method === "POST") {
      const { refreshToken } = await bodyJson(request) as { refreshToken?: string };
      if (refreshToken) await execute(`DELETE FROM sessions WHERE refresh_token=$1`, [refreshToken]);
      return json({ ok: true });
    }

    if (path === "/profile" && method === "PUT") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { displayName, avatarColor } = await bodyJson(request) as { displayName?: string; avatarColor?: string };
      if (displayName) await execute(`UPDATE profiles SET display_name=$1,updated_at=NOW() WHERE user_id=$2`, [displayName, payload.sub]);
      if (avatarColor) await execute(`UPDATE profiles SET avatar_color=$1,updated_at=NOW() WHERE user_id=$2`, [avatarColor, payload.sub]);
      return json({ ok: true });
    }

    // ── Wallet ──────────────────────────────────────────────────────────────────

    if (path === "/wallet" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);

      const wallet = await queryOne<{ available_sats: number; vault_sats: number }>(
        `SELECT available_sats,vault_sats FROM wallets WHERE user_id=$1`, [payload.sub]
      );
      if (!wallet) return err("Wallet not found", 404);

      const vaults = await query<{ vault_type: string; current_sats: number; goal_sats: number; locked_until: string | null }>(
        `SELECT vault_type,current_sats,goal_sats,locked_until FROM vaults WHERE user_id=$1 AND status='active'`, [payload.sub]
      );
      let lockedVaultSats = 0, openVaultSats = 0;
      for (const v of vaults) {
        const isLocked = v.locked_until && new Date(v.locked_until) > new Date();
        if (v.vault_type === "hodl" && isLocked) lockedVaultSats += Number(v.current_sats);
        else openVaultSats += Number(v.current_sats);
      }

      const dep = await queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(amount_sats),0) as total FROM transactions WHERE user_id=$1 AND type='deposit' AND status='confirmed'`,
        [payload.sub]
      );
      return json({
        availableSats: Number(wallet.available_sats),
        vaultSats: Number(wallet.vault_sats),
        lockedVaultSats, openVaultSats,
        totalSats: Number(wallet.available_sats) + Number(wallet.vault_sats),
        totalDeposited: Number(dep?.total ?? 0),
      });
    }

    // ── Vaults ──────────────────────────────────────────────────────────────────

    if (path === "/vaults" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const vaults = await query(
        `SELECT * FROM vaults WHERE user_id=$1 AND status='active' ORDER BY created_at DESC`, [payload.sub]
      );
      return json(vaults.map(v => normalizeVault(v as Record<string, unknown>)));
    }

    if (path === "/vaults" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const body = await bodyJson(request);
      const {
        name, vaultType, emoji = "💰", accent = "btc", goalSats, goalFiat,
        currency = "ZMW", lockMonths = 0, goalDescription = "",
        contributionFrequency, scheduledContributionAmountSats,
        scheduledContributionDay, contributionRemindersEnabled = false,
        priceShieldEnabled = false,
      } = body as {
        name: string; vaultType: string; emoji?: string; accent?: string;
        goalSats: number; goalFiat?: number; currency?: string; lockMonths?: number;
        goalDescription?: string; contributionFrequency?: StackContributionFrequency;
        scheduledContributionAmountSats?: number; scheduledContributionDay?: number;
        contributionRemindersEnabled?: boolean; priceShieldEnabled?: boolean;
      };
      if (!name || !vaultType || !goalSats) return err("name, vaultType, goalSats required");
      if (vaultType !== "stack" && vaultType !== "hodl") return err("Invalid vaultType");
      try {
        validateMobileStackSchedule(
          vaultType,
          contributionFrequency,
          scheduledContributionAmountSats,
          scheduledContributionDay,
          contributionRemindersEnabled,
        );
      } catch (e: unknown) {
        return err(e instanceof Error ? e.message : "Invalid Stack contribution plan");
      }

      if (vaultType === "hodl" && !HODL_COMMITMENT_MONTHS.includes(Number(lockMonths) as 3 | 6 | 12 | 18 | 24)) {
        return err("HODL commitment must be 3, 6, 12, 18, or 24 months");
      }
      const commitmentStart = new Date();
      const lockedUntil = vaultType === "hodl"
        ? addHodlCommitmentMonths(commitmentStart, Number(lockMonths)).toISOString()
        : null;
      const commitmentMonths = vaultType === "hodl" ? Number(lockMonths) : null;
      const vault = await queryOne(
        `INSERT INTO vaults(
           user_id,name,vault_type,emoji,accent,goal_sats,goal_fiat,currency,
           locked_until,commitment_months,withdrawal_penalty_pct,goal_description,
           contribution_frequency,scheduled_contribution_amount_sats,
           scheduled_contribution_day,contribution_reminders_enabled,price_shield_enabled
         )
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [
          payload.sub, name, vaultType, emoji, accent, goalSats, goalFiat ?? null,
          currency, lockedUntil, commitmentMonths, vaultType === "stack" ? 45 : 0,
          vaultType === "stack" ? goalDescription.trim() : "",
          vaultType === "stack" ? contributionFrequency ?? null : null,
          vaultType === "stack" ? scheduledContributionAmountSats ?? null : null,
          vaultType === "stack" ? scheduledContributionDay ?? null : null,
           vaultType === "stack" ? contributionRemindersEnabled : false,
           !!priceShieldEnabled,
        ]
      );
      await execute(`INSERT INTO activity_logs(user_id,action,title,meta) VALUES($1,'vault_created',$2,$3)`,
        [payload.sub, `Created "${name}" vault`, `${vaultType} Vault`]);
      return json(normalizeVault(vault as Record<string, unknown>));
    }

    const vaultShieldPath = path.match(/^\/vaults\/([^/]+)\/price-shield$/);
    if (vaultShieldPath && method === "PUT") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { enabled } = await bodyJson(request) as { enabled?: boolean };
      if (typeof enabled !== "boolean") return err("enabled must be a boolean", 400);
      const updated = await queryOne<{ price_shield_enabled: boolean }>(
        `UPDATE vaults SET price_shield_enabled=$1,updated_at=NOW()
         WHERE id=$2 AND user_id=$3 AND status='active'
         RETURNING price_shield_enabled`,
        [enabled, vaultShieldPath[1], payload.sub],
      );
      if (!updated) return err("Vault not found", 404);
      return json({ ok: true, priceShieldEnabled: updated.price_shield_enabled });
    }

    const vaultSingle = path.match(/^\/vaults\/([^/]+)$/);
    if (vaultSingle && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const vault = await queryOne(`SELECT * FROM vaults WHERE id=$1 AND user_id=$2`, [vaultSingle[1], payload.sub]);
      if (!vault) return err("Vault not found", 404);
      return json(normalizeVault(vault as Record<string, unknown>));
    }

    if (vaultSingle && method === "PUT") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const body = await bodyJson(request) as {
        name?: string; goalSats?: number; goalDescription?: string;
        contributionFrequency?: StackContributionFrequency;
        scheduledContributionAmountSats?: number;
        scheduledContributionDay?: number | null;
        contributionRemindersEnabled?: boolean;
      };
      try {
        validateMobileStackSchedule(
          "stack",
          body.contributionFrequency,
          body.scheduledContributionAmountSats,
          body.scheduledContributionDay ?? undefined,
          body.contributionRemindersEnabled,
        );
      } catch (e: unknown) {
        return err(e instanceof Error ? e.message : "Invalid Stack contribution plan");
      }
      if (!body.name?.trim() || !Number.isInteger(body.goalSats) || Number(body.goalSats) <= 0
        || typeof body.goalDescription !== "string" || typeof body.contributionRemindersEnabled !== "boolean"
        || !body.contributionFrequency || !Number.isInteger(body.scheduledContributionAmountSats)
        || Number(body.scheduledContributionAmountSats) <= 0) {
        return err("name, goal, purpose, contribution plan, and reminder setting are required");
      }
      const updated = await queryOne(
        `UPDATE vaults
         SET name=$1,goal_sats=$2,goal_description=$3,contribution_frequency=$4,
             scheduled_contribution_amount_sats=$5,scheduled_contribution_day=$6,
             contribution_reminders_enabled=$7,updated_at=NOW()
         WHERE id=$8 AND user_id=$9 AND vault_type='stack' AND status='active'
         RETURNING *`,
        [
          body.name.trim(), body.goalSats, body.goalDescription.trim(),
          body.contributionFrequency, body.scheduledContributionAmountSats,
          body.scheduledContributionDay ?? null, body.contributionRemindersEnabled,
          vaultSingle[1], payload.sub,
        ],
      );
      if (!updated) return err("Stack Vault not found", 404);
      return json(normalizeVault(updated as Record<string, unknown>));
    }

    if (path === "/stack-contributions" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const vaultId = new URL(request.url).searchParams.get("vaultId");
      if (!vaultId) return err("vaultId required");
      return json(await getScheduledContributions(payload.sub, vaultId));
    }

    const stackContributionSkip = path.match(/^\/stack-contributions\/([^/]+)\/skip$/);
    if (stackContributionSkip && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      try {
        await skipScheduledContribution(stackContributionSkip[1], payload.sub);
        return json({ ok: true, status: "skipped" });
      } catch (e: unknown) {
        return err(e instanceof Error ? e.message : "Unable to skip contribution");
      }
    }

    const vaultDeposit = path.match(/^\/vaults\/([^/]+)\/deposit$/);
    if (vaultDeposit && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { amountSats, scheduledContributionId } = await bodyJson(request) as {
        amountSats: number; scheduledContributionId?: string;
      };
      if (!Number.isInteger(amountSats) || amountSats <= 0) return err("amountSats must be a positive whole number");
      const vaultId = vaultDeposit[1];

      const vault = await queryOne<{ id: string; name: string }>(
        `SELECT id,name FROM vaults WHERE id=$1 AND user_id=$2 AND status='active'`, [vaultId, payload.sub]
      );
      if (!vault) return err("Vault not found", 404);
      if (scheduledContributionId) {
        try {
          await validateScheduledContribution(scheduledContributionId, payload.sub, vaultId);
        } catch (e: unknown) {
          return err(e instanceof Error ? e.message : "Scheduled contribution is not available");
        }
      }

      const wallet = await queryOne<{ available_sats: number }>(
        `SELECT available_sats FROM wallets WHERE user_id=$1`, [payload.sub]
      );
      if (!wallet || Number(wallet.available_sats) < amountSats) return err("Insufficient balance");

      await execute(`UPDATE wallets SET available_sats=available_sats-$1,vault_sats=vault_sats+$1,updated_at=NOW() WHERE user_id=$2`, [amountSats, payload.sub]);
      await execute(`UPDATE vaults SET current_sats=current_sats+$1,last_deposit_at=NOW(),streak_days=CASE WHEN last_deposit_at > NOW()-INTERVAL '48 hours' THEN streak_days+1 ELSE 1 END,updated_at=NOW() WHERE id=$2`, [amountSats, vaultId]);
      await execute(
        `INSERT INTO transactions(
           user_id,vault_id,type,amount_sats,status,method,scheduled_contribution_id
         )
         VALUES($1,$2,'vault_deposit',$3,'confirmed','internal',$4)`,
        [payload.sub, vaultId, amountSats, scheduledContributionId ?? null],
      );
      if (scheduledContributionId) {
        await markScheduledContributionCompleted(scheduledContributionId, amountSats);
      }
      await execute(`INSERT INTO activity_logs(user_id,action,title,meta) VALUES($1,'vault_deposit',$2,$3)`, [payload.sub, `Added ${amountSats} sats to ${vault.name}`, vault.name]);

      const updated = await queryOne<{ current_sats: number }>(`SELECT current_sats FROM vaults WHERE id=$1`, [vaultId]);
      return json({ ok: true, newBalance: Number(updated!.current_sats) });
    }

    const vaultWithdraw = path.match(/^\/vaults\/([^/]+)\/withdraw$/);
    if (vaultWithdraw && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { amountSats, requestId } = await bodyJson(request) as { amountSats: number; requestId?: string };
      if (!Number.isInteger(amountSats) || amountSats <= 0) return err("amountSats must be a positive whole number");
      try {
        return json(await withdrawFromVaultAtomic({
          userId: payload.sub,
          vaultId: vaultWithdraw[1],
          amountSats,
          requestId,
        }));
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : "Withdrawal failed";
        return err(message, message === "Vault not found" ? 404 : 400);
      }
    }

    // ── Lightning ────────────────────────────────────────────────────────────────

    if (path === "/lightning/invoice" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { amountSats, memo, vaultId, scheduledContributionId } = await bodyJson(request) as {
        amountSats: number; memo?: string; vaultId?: string; scheduledContributionId?: string;
      };
      if (!amountSats || amountSats < 1) return err("amountSats required");
      const invoice = await createLightningInvoice(payload.sub, amountSats, memo, vaultId, scheduledContributionId);
      return json(invoice);
    }

    const lnStatus = path.match(/^\/lightning\/status\/(.+)$/);
    if (lnStatus && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const paymentHash = lnStatus[1];

      const tx = await queryOne<{
        id: string; status: string; amount_sats: number; vault_id: string | null;
        lightning_invoice: string; scheduled_contribution_id: string | null;
      }>(
        `SELECT id,status,amount_sats,vault_id,lightning_invoice,scheduled_contribution_id
         FROM transactions WHERE lightning_payment_hash=$1 AND user_id=$2`,
        [paymentHash, payload.sub]
      );
      if (!tx) return err("Invoice not found", 404);

      if (tx.status === "pending" && tx.lightning_invoice) {
        const blinkStatus = await getLightningInvoiceStatus(tx.lightning_invoice);
        if (blinkStatus === "PAID") {
          await execute(`UPDATE transactions SET status='confirmed',updated_at=NOW() WHERE id=$1`, [tx.id]);
          if (tx.vault_id) await creditVault(payload.sub, tx.vault_id, Number(tx.amount_sats));
          else await creditWallet(payload.sub, Number(tx.amount_sats));
          await markScheduledContributionCompleted(tx.scheduled_contribution_id, Number(tx.amount_sats));
          await execute(`INSERT INTO notifications(user_id,kind,title,body) VALUES($1,'deposit','Lightning deposit confirmed',$2)`,
            [payload.sub, `Your deposit of ${tx.amount_sats} sats has arrived.`]);
          await execute(`INSERT INTO activity_logs(user_id,action,title,meta) VALUES($1,'deposit',$2,$3)`,
            [payload.sub, `${tx.amount_sats} sats deposited via Lightning`, "Lightning"]);
          return json({ status: "confirmed", amountSats: Number(tx.amount_sats) });
        }
        if (blinkStatus === "EXPIRED") {
          await execute(`UPDATE transactions SET status='failed',updated_at=NOW() WHERE id=$1`, [tx.id]);
          await markScheduledContributionFailed(tx.scheduled_contribution_id);
          return json({ status: "failed", amountSats: Number(tx.amount_sats) });
        }
      }
      return json({ status: tx.status, amountSats: Number(tx.amount_sats) });
    }

    // ── Mobile Money ─────────────────────────────────────────────────────────────

    if (path === "/mobile-money/deposit" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { phone, amountSats, provider, vaultId, scheduledContributionId } = await bodyJson(request) as {
        phone: string; amountSats: number; provider: string; vaultId?: string;
        scheduledContributionId?: string;
      };
      if (!phone || !Number.isInteger(amountSats) || amountSats <= 0 || !provider) {
        return err("phone, whole-sat amountSats, provider required");
      }
      if (scheduledContributionId) {
        if (!vaultId) return err("Scheduled contribution requires a Stack Vault destination");
        try {
          await validateScheduledContribution(scheduledContributionId, payload.sub, vaultId);
        } catch (e: unknown) {
          return err(e instanceof Error ? e.message : "Scheduled contribution is not available");
        }
      }

      const priceRow = await queryOne<{ price_zmw: number }>(
        `SELECT price_zmw FROM btc_prices ORDER BY fetched_at DESC LIMIT 1`
      );
      const btcPriceZmw = priceRow ? Number(priceRow.price_zmw) : 40000;
      const amountZmw = parseFloat(((amountSats / 100_000_000) * btcPriceZmw).toFixed(2));
      const externalId = `ustack-deposit-${Date.now()}-${payload.sub.slice(0, 8)}`;

      // vault_id must be a column (not only in metadata) — the Lipila webhook handler
      // reads it via RETURNING to decide whether to credit the vault or main wallet.
      const tx = await queryOne<{ id: string }>(
        `INSERT INTO transactions(
           user_id,type,amount_sats,status,method,vault_id,metadata,scheduled_contribution_id
         )
         VALUES($1,'deposit',$2,'pending','mobile_money',$3,$4,$5) RETURNING id`,
        [payload.sub, amountSats, vaultId ?? null,
         JSON.stringify({ phone, provider, amountZmw, externalId }), scheduledContributionId ?? null]
      );

      try {
        // requestPayment expects LipilaPaymentRequest: { phone, amountZmw, externalId, narration? }
        const result = await requestPayment({ phone, amountZmw, externalId,
          narration: `UStack Bitcoin deposit via ${provider}` });

        // Store the Lipila transactionId so the webhook can match this row
        // via metadata->>'lipilaTransactionId' as a fallback lookup key
        await execute(
          `UPDATE transactions SET metadata=metadata || $1::jsonb WHERE id=$2`,
          [JSON.stringify({ lipilaTransactionId: result.transactionId }), tx!.id]
        );

        return json({
          ok: true, pending: true, amountSats, amountZmw,
          transactionId: result.transactionId, txId: tx!.id,
        });
      } catch (e: unknown) {
        await execute(`UPDATE transactions SET status='failed',updated_at=NOW() WHERE id=$1`, [tx!.id]);
        await markScheduledContributionFailed(scheduledContributionId ?? null);
        throw e;
      }
    }

    // Status polling — checks Lipila's live status and settles the deposit when confirmed.
    // This uses the same idempotent settlement function as the background worker.
    if (path === "/mobile-money/deposit/status" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const txId = new URL(request.url).searchParams.get("txId");
      if (!txId) return err("txId required");

      const tx = await queryOne<{
        id: string; user_id: string; status: "pending" | "processing" | "confirmed" | "failed";
        amount_sats: string; vault_id: string | null; metadata: unknown;
        scheduled_contribution_id: string | null;
      }>(
        `SELECT id, user_id, status, amount_sats, vault_id, metadata, scheduled_contribution_id
         FROM transactions WHERE id=$1 AND user_id=$2`,
        [txId, payload.sub]
      );
      if (!tx) return err("Transaction not found", 404);

      if (tx.status !== "pending") {
        return json({ status: tx.status, amountSats: Number(tx.amount_sats) });
      }

      const meta = typeof tx.metadata === "object"
        ? tx.metadata as { lipilaTransactionId?: string; externalId?: string }
        : JSON.parse(String(tx.metadata || "{}")) as { lipilaTransactionId?: string; externalId?: string };
      const lipilaId = meta.lipilaTransactionId ?? meta.externalId;

      if (!lipilaId) {
        return json({ status: tx.status, amountSats: Number(tx.amount_sats) });
      }

      try {
        const lipilaStatus = (await getLipilaStatus(lipilaId)).status;

        if (lipilaStatus === "PENDING") {
          return json({ status: "pending", amountSats: Number(tx.amount_sats) });
        }

        if (lipilaStatus === "FAILED") {
          await execute(
            `UPDATE transactions SET status='failed', updated_at=NOW()
             WHERE id=$1 AND status='pending'`,
            [txId],
          );
          await markScheduledContributionFailed(tx.scheduled_contribution_id);
          return json({ status: "failed", amountSats: Number(tx.amount_sats) });
        }

        const settled = await settleMobileMoneyDeposit(tx, "[momo-status]");
        return json({ status: settled.status, amountSats: settled.amountSats });
      } catch (e) {
        // Lipila/Blink errors are temporary. Keep the transaction pending so
        // the worker or the next foreground poll can retry.
        console.warn("[momo-status] Reconciliation attempt failed; will retry:", e);
        return json({ status: tx.status, amountSats: Number(tx.amount_sats) });
      }
    }

    // ── Activity ─────────────────────────────────────────────────────────────────

    if (path === "/activity" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const url = new URL(request.url);
      const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "30"), 100);
      const logs = await query<{ id: string; action: string; title: string; meta: string; created_at: string }>(
        `SELECT id,action,title,meta,created_at FROM activity_logs WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2`,
        [payload.sub, limit]
      );
      return json(logs.map(l => ({ id: l.id, kind: l.action, title: l.title, meta: l.meta, when: timeAgo(new Date(l.created_at)), createdAt: l.created_at })));
    }

    if (path === "/transactions" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const url = new URL(request.url);
      const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "30"), 100);
      const txs = await query<{
        id: string; type: string; amount_sats: number | string; status: string;
        method: string | null; vault_name: string | null; vault_emoji: string | null;
        created_at: string | Date;
      }>(
        `SELECT t.*,v.name as vault_name,v.emoji as vault_emoji FROM transactions t LEFT JOIN vaults v ON t.vault_id=v.id WHERE t.user_id=$1 ORDER BY t.created_at DESC LIMIT $2`,
        [payload.sub, limit]
      );
      return json(txs.map(t => ({
        id: t.id, type: t.type, amountSats: Number(t.amount_sats), status: t.status, method: t.method,
        vaultName: t.vault_name, vaultEmoji: t.vault_emoji,
        when: timeAgo(new Date(t.created_at)), createdAt: t.created_at,
      })));
    }

    if (path === "/notifications" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const notifs = await query<{
        id: string; kind: string; title: string; body: string; unread: boolean;
        created_at: string | Date;
        data: { type?: string; scheduledContributionId?: string; vaultId?: string; amountSats?: number };
        contribution_status: "pending" | "completed" | "skipped" | "failed" | null;
        contribution_actionable: boolean | null;
      }>(
        `SELECT n.id,n.kind,n.title,n.body,n.unread,n.created_at,n.data,
                sc.status AS contribution_status,
                (sc.status='pending' AND NOT EXISTS (
                  SELECT 1 FROM transactions t WHERE t.scheduled_contribution_id=sc.id
                )) AS contribution_actionable
         FROM notifications n
         LEFT JOIN scheduled_contributions sc
           ON sc.id::text=n.data->>'scheduledContributionId'
         WHERE n.user_id=$1 ORDER BY n.created_at DESC LIMIT 50`,
        [payload.sub]
      );
      return json(notifs.map(n => ({
        id: n.id, kind: n.kind, title: n.title, body: n.body, unread: n.unread,
        data: n.data, contributionStatus: n.contribution_status,
        contributionActionable: Boolean(n.contribution_actionable),
        when: timeAgo(new Date(n.created_at)),
      })));
    }

    if (path === "/notifications/read" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      await execute(`UPDATE notifications SET unread=false WHERE user_id=$1`, [payload.sub]);
      return json({ ok: true });
    }

    if (path === "/price-shield/ack" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { eventId, vaultId } = await bodyJson(request) as { eventId?: string; vaultId?: string };
      if (!eventId || !vaultId) return err("eventId and vaultId required", 400);
      const acknowledged = await acknowledgePriceShieldAlert(payload.sub, eventId, vaultId);
      if (!acknowledged) return err("PriceShield alert not found", 404);
      await execute(
        `UPDATE notifications SET unread=FALSE
         WHERE user_id=$1 AND data->>'eventId'=$2 AND data->>'vaultId'=$3`,
        [payload.sub, eventId, vaultId],
      );
      return json({ ok: true, fundsChanged: false });
    }

    if (path === "/price-shield/action" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { eventId, vaultId, action } = await bodyJson(request) as {
        eventId?: string; vaultId?: string; action?: string;
      };
      if (!eventId || !vaultId || (action !== "review_opened" && action !== "review_cancelled")) {
        return err("Valid review action, eventId and vaultId required", 400);
      }
      const recorded = await recordPriceShieldUserAction(payload.sub, eventId, vaultId, action);
      if (!recorded) return err("PriceShield review action is no longer available", 404);
      return json({ ok: true });
    }

    // ── Price ────────────────────────────────────────────────────────────────────

    if (path === "/price" && method === "GET") {
      const price = await queryOne<{
        price_usd: number | string; price_zmw: number | string;
        change_24h_pct: number | string | null; reference_price_usd: number | string | null;
        reference_at: string | Date | null; fetched_at: string | Date;
        last_price_error_at: string | Date | null;
      }>(
        `SELECT p.price_usd,p.price_zmw,p.change_24h_pct,p.reference_price_usd,
                p.reference_at,p.fetched_at,c.last_price_error_at
         FROM btc_prices p LEFT JOIN price_shield_config c ON c.id=1
         ORDER BY p.fetched_at DESC LIMIT 1`
      );
      if (!price) {
        return json({ priceUsd: 0, priceZmw: 0, change24hPct: null, referencePriceUsd: null, referenceAt: null, cachedAt: null, stale: true });
      }
      return json({
        priceUsd: Number(price.price_usd),
        priceZmw: Number(price.price_zmw),
        change24hPct: price.change_24h_pct == null ? null : Number(price.change_24h_pct),
        referencePriceUsd: price.reference_price_usd == null ? null : Number(price.reference_price_usd),
        referenceAt: price.reference_at,
        cachedAt: price.fetched_at,
        stale: Boolean(price.last_price_error_at) || isBtcPriceStale(price.fetched_at),
      });
    }

    // ── Security ──────────────────────────────────────────────────────────────────

    if (path === "/security" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const p = await queryOne<{ transaction_pin_enabled: boolean; biometric_enabled: boolean; failed_pin_attempts: number; transaction_lock_until: string | null }>(
        `SELECT transaction_pin_enabled,biometric_enabled,failed_pin_attempts,transaction_lock_until FROM profiles WHERE user_id=$1`, [payload.sub]
      );
      const lockUntil = p?.transaction_lock_until ? new Date(p.transaction_lock_until) : null;
      const locked = lockUntil ? lockUntil > new Date() : false;
      return json({
        pinEnabled: p?.transaction_pin_enabled ?? false,
        biometricEnabled: p?.biometric_enabled ?? false,
        locked, lockSecondsRemaining: locked && lockUntil ? Math.ceil((lockUntil.getTime() - Date.now()) / 1000) : 0,
        failedAttempts: p?.failed_pin_attempts ?? 0,
      });
    }

    if (path === "/security/pin/setup" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { pin } = await bodyJson(request) as { pin?: string };
      if (!pin || pin.length !== 6) return err("6-digit PIN required");
      const hashed = await hashPin(pin);
      await execute(
        `UPDATE profiles SET transaction_pin_hash=$1,transaction_pin_enabled=true,transaction_pin_created_at=NOW(),transaction_pin_updated_at=NOW(),updated_at=NOW() WHERE user_id=$2`,
        [hashed, payload.sub]
      );
      return json({ ok: true });
    }

    if (path === "/security/pin/verify" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { pin } = await bodyJson(request) as { pin?: string };
      if (!pin) return err("PIN required");

      const p = await queryOne<{ transaction_pin_hash: string | null; failed_pin_attempts: number; transaction_lock_until: string | null }>(
        `SELECT transaction_pin_hash,failed_pin_attempts,transaction_lock_until FROM profiles WHERE user_id=$1`, [payload.sub]
      );
      if (!p?.transaction_pin_hash) return err("PIN not set up");
      const lockUntil = p.transaction_lock_until ? new Date(p.transaction_lock_until) : null;
      if (lockUntil && lockUntil > new Date()) return err("Account locked due to too many attempts", 403);

      const valid = await verifyPinHash(pin, p.transaction_pin_hash);
      if (!valid) {
        const attempts = p.failed_pin_attempts + 1;
        if (attempts >= 5) {
          await execute(`UPDATE profiles SET failed_pin_attempts=$1,transaction_lock_until=NOW()+INTERVAL '30 minutes',updated_at=NOW() WHERE user_id=$2`, [attempts, payload.sub]);
          return err("Too many failed attempts. Account locked for 30 minutes.", 403);
        }
        await execute(`UPDATE profiles SET failed_pin_attempts=$1,updated_at=NOW() WHERE user_id=$2`, [attempts, payload.sub]);
        return err(`Incorrect PIN. ${5 - attempts} attempt(s) remaining.`, 401);
      }

      await execute(`UPDATE profiles SET failed_pin_attempts=0,transaction_lock_until=NULL,updated_at=NOW() WHERE user_id=$1`, [payload.sub]);
      const txAuthToken = await signTxAuthToken(payload.sub);
      return json({ ok: true, txAuthToken });
    }

    if (path === "/security/biometric" && method === "PUT") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { enabled } = await bodyJson(request) as { enabled?: boolean };
      await execute(`UPDATE profiles SET biometric_enabled=$1,updated_at=NOW() WHERE user_id=$2`, [!!enabled, payload.sub]);
      return json({ ok: true });
    }

    // ── Price Protection ──────────────────────────────────────────────────────────

    if (path === "/price-protection" && method === "GET") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const pp = await queryOne(`SELECT enabled,threshold_pct,asset_state FROM price_protection WHERE user_id=$1`, [payload.sub]);
      return json(pp ?? { enabled: false, threshold_pct: 5, asset_state: "btc" });
    }

    if (path === "/price-protection" && method === "PUT") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { enabled, thresholdPct } = await bodyJson(request) as { enabled?: boolean; thresholdPct?: number };
      await execute(`UPDATE price_protection SET enabled=$1,threshold_pct=$2,updated_at=NOW() WHERE user_id=$3`, [!!enabled, thresholdPct ?? 5, payload.sub]);
      return json({ ok: true });
    }

    // ── Push token ────────────────────────────────────────────────────────────

    if (path === "/notifications/push-token" && method === "POST") {
      const payload = await getPayload(request);
      if (!payload) return err("Unauthorized", 401);
      const { token } = await bodyJson(request) as { token?: string };
      if (typeof token !== "string" || !/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token)) {
        return err("A valid Expo push token is required", 400);
      }
      await execute(
        `UPDATE profiles SET push_token=$1, updated_at=NOW() WHERE user_id=$2`,
        [token, payload.sub]
      );
      await execute(
        `UPDATE price_shield_push_outbox SET status='pending',attempt_count=0,next_attempt_at=NOW()
         WHERE user_id=$1 AND channel='push' AND status IN ('pending','failed')
           AND created_at>NOW()-INTERVAL '24 hours'`,
        [payload.sub],
      );
      return json({ ok: true });
    }

    return err("Not found", 404);

  } catch (e: unknown) {
    console.error("[mobile-api]", e);
    return err(e instanceof Error ? e.message : "Internal server error", 500);
  }
}
