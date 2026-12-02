import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, execute } from "../db/index.server";
import { verifyToken } from "../auth.server";
import { lockIntoVault } from "./wallet.functions";
import { HODL_COMMITMENT_MONTHS, addHodlCommitmentMonths } from "../hodl-penalty";
import { withdrawFromVaultAtomic } from "./vault-withdrawal.server";
import {
  getScheduledContributions,
  markScheduledContributionCompleted,
  skipScheduledContribution,
  validateScheduledContribution,
} from "./stack-contributions.server";
import {
  getNextStackContributionDate,
  type StackContributionFrequency,
} from "../stack-schedule";

export interface Vault {
  id: string;
  user_id: string;
  name: string;
  vault_type: "stack" | "hodl";
  emoji: string;
  accent: "btc" | "purple" | "teal" | "blue" | "rose" | "gold";
  goal_sats: number;
  current_sats: number;
  goal_fiat: number;
  currency: string;
  locked_until: string | null;
  commitment_months: number | null;
  withdrawal_penalty_pct: number;
  goal_description: string;
  contribution_frequency: StackContributionFrequency | null;
  scheduled_contribution_amount_sats: string | number | null;
  scheduled_contribution_day: number | null;
  contribution_reminders_enabled: boolean;
  price_shield_enabled: boolean;
  status: string;
  streak_days: number;
  last_deposit_at: string | null;
  created_at: string;
}

export const getVaults = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: z.string() }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");

    const vaults = await query<Vault>(
      `SELECT * FROM vaults WHERE user_id=$1 AND status='active' ORDER BY created_at DESC`,
      [payload.sub]
    );
    return vaults.map(normalizeVault);
  });

export const getVault = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: z.string(), vaultId: z.string() }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");

    const vault = await queryOne<Vault>(
      `SELECT * FROM vaults WHERE id=$1 AND user_id=$2`,
      [data.vaultId, payload.sub]
    );
    if (!vault) throw new Error("Vault not found");
    return normalizeVault(vault);
  });

export const createVault = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    token: z.string(),
    name: z.string().min(1).max(50),
    vaultType: z.enum(["stack", "hodl"]),
    emoji: z.string().default("💰"),
    accent: z.enum(["btc", "purple", "teal", "blue", "rose", "gold"]).default("btc"),
    goalSats: z.number().int().positive(),
    goalFiat: z.number().optional(),
    currency: z.string().default("ZMW"),
    lockMonths: z.number().int().min(0).default(0),
    goalDescription: z.string().max(240).optional(),
    contributionFrequency: z.enum(["daily", "weekly", "monthly"]).optional(),
    scheduledContributionAmountSats: z.number().int().positive().optional(),
    scheduledContributionDay: z.number().int().min(0).max(31).optional(),
    contributionRemindersEnabled: z.boolean().optional(),
    priceShieldEnabled: z.boolean().optional(),
  }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");

    if (data.vaultType === "hodl" && !HODL_COMMITMENT_MONTHS.includes(data.lockMonths as 3 | 6 | 12 | 18 | 24)) {
      throw new Error("HODL commitment must be 3, 6, 12, 18, or 24 months");
    }
    validateStackSchedule(
      data.vaultType,
      data.contributionFrequency,
      data.scheduledContributionAmountSats,
      data.scheduledContributionDay,
      data.contributionRemindersEnabled,
    );

    const commitmentStart = new Date();
    const lockedUntil = data.vaultType === "hodl"
      ? addHodlCommitmentMonths(commitmentStart, data.lockMonths).toISOString()
      : null;
    const commitmentMonths = data.vaultType === "hodl" ? data.lockMonths : null;
    const penalty = data.vaultType === "stack" ? 45 : 0;

    const vault = await queryOne<Vault>(
      `INSERT INTO vaults(
         user_id, name, vault_type, emoji, accent, goal_sats, goal_fiat, currency,
         locked_until, commitment_months, withdrawal_penalty_pct, goal_description,
         contribution_frequency, scheduled_contribution_amount_sats,
         scheduled_contribution_day, contribution_reminders_enabled, price_shield_enabled
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING *`,
      [payload.sub, data.name, data.vaultType, data.emoji, data.accent, data.goalSats,
       data.goalFiat ?? null, data.currency, lockedUntil, commitmentMonths, penalty,
       data.vaultType === "stack" ? data.goalDescription?.trim() ?? "" : "",
       data.vaultType === "stack" ? data.contributionFrequency ?? null : null,
       data.vaultType === "stack" ? data.scheduledContributionAmountSats ?? null : null,
       data.vaultType === "stack" ? data.scheduledContributionDay ?? null : null,
        data.vaultType === "stack" ? data.contributionRemindersEnabled ?? false : false,
        data.priceShieldEnabled ?? false]
    );

    await logActivity(payload.sub, "vault_created", `Created "${data.name}" vault`,
      `${data.vaultType === "hodl" ? "Hodl" : "Stack"} Vault`);

    return normalizeVault(vault!);
  });

export const updateStackVault = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    token: z.string(),
    vaultId: z.string(),
    name: z.string().min(1).max(50),
    goalSats: z.number().int().positive(),
    goalDescription: z.string().max(240),
    contributionFrequency: z.enum(["daily", "weekly", "monthly"]),
    scheduledContributionAmountSats: z.number().int().positive(),
    scheduledContributionDay: z.number().int().min(0).max(31).nullable(),
    contributionRemindersEnabled: z.boolean(),
  }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");
    validateStackSchedule(
      "stack",
      data.contributionFrequency,
      data.scheduledContributionAmountSats,
      data.scheduledContributionDay ?? undefined,
      data.contributionRemindersEnabled,
    );
    const updated = await queryOne<Vault>(
      `UPDATE vaults
       SET name=$1, goal_sats=$2, goal_description=$3,
           contribution_frequency=$4, scheduled_contribution_amount_sats=$5,
           scheduled_contribution_day=$6, contribution_reminders_enabled=$7,
           updated_at=NOW()
       WHERE id=$8 AND user_id=$9 AND vault_type='stack' AND status='active'
       RETURNING *`,
      [
        data.name.trim(),
        data.goalSats,
        data.goalDescription.trim(),
        data.contributionFrequency,
        data.scheduledContributionAmountSats,
        data.scheduledContributionDay,
        data.contributionRemindersEnabled,
        data.vaultId,
        payload.sub,
      ],
    );
    if (!updated) throw new Error("Stack Vault not found");
    return normalizeVault(updated);
  });

export const updateVaultPriceShield = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    token: z.string(),
    vaultId: z.string().uuid(),
    enabled: z.boolean(),
  }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");
    const vault = await queryOne<{ id: string; price_shield_enabled: boolean }>(
      `UPDATE vaults SET price_shield_enabled=$1,updated_at=NOW()
       WHERE id=$2 AND user_id=$3 AND status='active'
       RETURNING id,price_shield_enabled`,
      [data.enabled, data.vaultId, payload.sub],
    );
    if (!vault) throw new Error("Vault not found");
    return { ok: true, priceShieldEnabled: vault.price_shield_enabled };
  });

export const getStackContributionHistory = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    token: z.string(),
    vaultId: z.string(),
    limit: z.number().int().min(1).max(100).default(30),
  }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");
    return getScheduledContributions(payload.sub, data.vaultId, data.limit);
  });

export const skipStackContribution = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: z.string(), contributionId: z.string() }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");
    await skipScheduledContribution(data.contributionId, payload.sub);
    return { ok: true, status: "skipped" as const };
  });

export const depositToVault = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    token: z.string(),
    vaultId: z.string(),
    amountSats: z.number().int().positive(),
    scheduledContributionId: z.string().uuid().optional(),
  }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");

    const vault = await queryOne<Vault>(
      `SELECT * FROM vaults WHERE id=$1 AND user_id=$2 AND status='active'`,
      [data.vaultId, payload.sub]
    );
    if (!vault) throw new Error("Vault not found");
    if (data.scheduledContributionId) {
      await validateScheduledContribution(data.scheduledContributionId, payload.sub, data.vaultId);
    }

    // Move sats from available → vault balance
    await lockIntoVault(payload.sub, data.amountSats);

    // Update vault
    const now = new Date().toISOString();
    await execute(
      `UPDATE vaults SET current_sats=current_sats+$1, last_deposit_at=NOW(),
       streak_days=CASE WHEN last_deposit_at > NOW()-INTERVAL '48 hours' THEN streak_days+1 ELSE 1 END,
       updated_at=NOW() WHERE id=$2`,
      [data.amountSats, data.vaultId]
    );

    // Log transaction
    await execute(
      `INSERT INTO transactions(
         user_id, vault_id, type, amount_sats, status, method, scheduled_contribution_id
       )
       VALUES($1,$2,'vault_deposit',$3,'confirmed','internal',$4)`,
      [payload.sub, data.vaultId, data.amountSats, data.scheduledContributionId ?? null]
    );
    if (data.scheduledContributionId) {
      await markScheduledContributionCompleted(data.scheduledContributionId, data.amountSats);
    }

    await logActivity(payload.sub, "vault_deposit",
      `Added ${data.amountSats.toLocaleString()} sats to ${vault.name}`,
      `${vault.name} · Internal`);

    // Check milestones
    const updated = await queryOne<Vault>(`SELECT * FROM vaults WHERE id=$1`, [data.vaultId]);
    const pct = (Number(updated!.current_sats) / Number(updated!.goal_sats)) * 100;
    for (const milestone of [25, 50, 75, 100]) {
      const prev = ((Number(vault.current_sats)) / Number(vault.goal_sats)) * 100;
      if (prev < milestone && pct >= milestone) {
        await insertNotification(payload.sub, "milestone",
          `${vault.name} hit ${milestone}%!`,
          `You've saved ${milestone}% of your goal. Keep going!`);
        await logActivity(payload.sub, "milestone",
          `${vault.name} reached ${milestone}%`, "Milestone unlocked");
      }
    }

    return { ok: true, newBalance: Number(updated!.current_sats) };
  });

export const withdrawFromVault = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    token: z.string(),
    vaultId: z.string(),
    amountSats: z.number().int().positive(),
    requestId: z.string().min(1).max(120).optional(),
  }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");
    return withdrawFromVaultAtomic({
      userId: payload.sub,
      vaultId: data.vaultId,
      amountSats: data.amountSats,
      requestId: data.requestId,
    });
  });

// ── helpers ──────────────────────────────────────────────────────────────────

function normalizeVault(v: Vault) {
  const nowMs = Date.now();
  const lockedUntilMs = v.locked_until ? new Date(v.locked_until).getTime() : 0;
  const createdAtMs = v.created_at ? new Date(v.created_at).getTime() : nowMs;

  const daysRemaining = lockedUntilMs > nowMs
    ? Math.ceil((lockedUntilMs - nowMs) / (1000 * 60 * 60 * 24))
    : 0;

  // Time-based progress for hodl vaults: 0→1 over the full lock duration
  const lockDurationMs = lockedUntilMs > 0 ? lockedUntilMs - createdAtMs : 0;
  const lockElapsedMs = Math.max(0, nowMs - createdAtMs);
  const lockProgressPct = lockDurationMs > 0
    ? Math.min(lockElapsedMs / lockDurationMs, 1)
    : 0;

  // Days since vault was created (useful for stack vaults)
  const daysSinceCreated = Math.floor((nowMs - createdAtMs) / (1000 * 60 * 60 * 24));

  return {
    id: v.id,
    name: v.name,
    type: v.vault_type as "stack" | "hodl",
    emoji: v.emoji,
    accent: v.accent as "btc" | "purple" | "teal" | "blue" | "rose" | "gold",
    goalSats: Number(v.goal_sats),
    currentSats: Number(v.current_sats),
    goalFiat: Number(v.goal_fiat ?? 0),
    currency: v.currency,
    daysRemaining,
    daysSinceCreated,
    streakDays: Number(v.streak_days),
    lockProgressPct,
    locked: !!v.locked_until && new Date(v.locked_until) > new Date(),
    lockedUntil: v.locked_until,
    commitmentMonths: v.commitment_months == null ? null : Number(v.commitment_months),
    goalDescription: v.goal_description ?? "",
    contributionFrequency: v.contribution_frequency ?? null,
    priceShieldEnabled: v.price_shield_enabled ?? false,
    scheduledContributionAmountSats: v.scheduled_contribution_amount_sats == null
      ? null
      : Number(v.scheduled_contribution_amount_sats),
    scheduledContributionDay: v.scheduled_contribution_day == null
      ? null
      : Number(v.scheduled_contribution_day),
    contributionRemindersEnabled: Boolean(v.contribution_reminders_enabled),
    nextContributionDate: v.contribution_frequency
      ? getNextStackContributionDate(
          new Date(),
          v.contribution_frequency,
          v.scheduled_contribution_day == null ? null : Number(v.scheduled_contribution_day),
        )
      : null,
    penaltyPct: v.withdrawal_penalty_pct,
    status: v.status,
    createdAt: v.created_at,
  };
}

function validateStackSchedule(
  vaultType: "stack" | "hodl",
  frequency?: StackContributionFrequency,
  amountSats?: number,
  scheduledDay?: number,
  remindersEnabled?: boolean,
) {
  if (vaultType !== "stack") return;
  const hasSchedule = frequency != null || amountSats != null || scheduledDay != null || remindersEnabled === true;
  if (!hasSchedule) return;
  if (!frequency || !amountSats || !Number.isInteger(amountSats) || amountSats <= 0) {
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

async function logActivity(userId: string, action: string, title: string, meta: string) {
  await execute(
    `INSERT INTO activity_logs(user_id, action, title, meta) VALUES($1,$2,$3,$4)`,
    [userId, action, title, meta]
  );
}

async function insertNotification(userId: string, kind: string, title: string, body: string) {
  await execute(
    `INSERT INTO notifications(user_id, kind, title, body) VALUES($1,$2,$3,$4)`,
    [userId, kind, title, body]
  );
}
