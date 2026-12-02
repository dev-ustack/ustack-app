import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute } from "../db/index.server";
import { verifyToken } from "../auth.server";
import { acknowledgePriceShieldAlert, recordPriceShieldUserAction } from "./price-shield.server";

type StackNotificationData = {
  type?: string;
  scheduledContributionId?: string;
  vaultId?: string;
  amountSats?: number;
  eventId?: string;
  valueZmw?: number;
  change24hPct?: number;
};

export const getActivity = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: z.string(), limit: z.number().default(30) }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");

    const rows = await query<{
      id: string; action: string; title: string; meta: string; created_at: string;
    }>(
      `SELECT id, action, title, meta, created_at FROM activity_logs
       WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2`,
      [payload.sub, data.limit]
    );

    return rows.map((r) => ({
      id: r.id,
      kind: r.action as "deposit" | "milestone" | "streak" | "protection" | "withdraw" | "vault" | "vault_deposit" | "vault_withdraw" | "vault_created" | "login",
      title: r.title,
      meta: r.meta,
      when: timeAgo(new Date(r.created_at)),
    }));
  });

export const getNotifications = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: z.string() }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");

    const rows = await query<{
      id: string; kind: string; title: string; body: string; unread: boolean; created_at: string;
      data: StackNotificationData; contribution_status: "pending" | "completed" | "skipped" | "failed" | null;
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

    return rows.map((r) => ({
      id: r.id,
      kind: r.kind as "milestone" | "deposit" | "protection" | "summary" | "warning" | "stack_reminder" | "price_shield",
      title: r.title,
      body: r.body,
      when: timeAgo(new Date(r.created_at)),
      unread: r.unread,
      data: r.data,
      contributionStatus: r.contribution_status,
      contributionActionable: Boolean(r.contribution_actionable),
    }));
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: z.string() }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");
    await execute(`UPDATE notifications SET unread=false WHERE user_id=$1`, [payload.sub]);
    return { ok: true };
  });

export const keepBitcoinForPriceShieldAlert = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    token: z.string(),
    eventId: z.string().uuid(),
    vaultId: z.string().uuid(),
  }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");
    const acknowledged = await acknowledgePriceShieldAlert(payload.sub, data.eventId, data.vaultId);
    if (!acknowledged) throw new Error("PriceShield alert not found");
    await execute(
      `UPDATE notifications SET unread=FALSE
       WHERE user_id=$1 AND data->>'eventId'=$2 AND data->>'vaultId'=$3`,
      [payload.sub, data.eventId, data.vaultId],
    );
    return { ok: true, fundsChanged: false };
  });

export const recordPriceShieldAction = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    token: z.string(),
    eventId: z.string().uuid(),
    vaultId: z.string().uuid(),
    action: z.enum(["review_opened", "review_cancelled"]),
  }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");
    const recorded = await recordPriceShieldUserAction(
      payload.sub, data.eventId, data.vaultId, data.action,
    );
    if (!recorded) throw new Error("PriceShield review action is no longer available");
    return { ok: true };
  });

export const getTransactions = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: z.string(), limit: z.number().default(30) }))
  .handler(async ({ data }) => {
    const payload = await verifyToken(data.token);
    if (!payload) throw new Error("Unauthorized");

    const rows = await query<{
      id: string; type: string; amount_sats: string; status: string;
      method: string | null; vault_id: string | null; created_at: string;
    }>(
      `SELECT t.id, t.type, t.amount_sats, t.status, t.method, t.vault_id, t.created_at,
              v.name as vault_name
       FROM transactions t LEFT JOIN vaults v ON t.vault_id=v.id
       WHERE t.user_id=$1 ORDER BY t.created_at DESC LIMIT $2`,
      [payload.sub, data.limit]
    );

    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      amountSats: Number(r.amount_sats),
      status: r.status,
      method: r.method,
      vaultId: r.vault_id,
      when: timeAgo(new Date(r.created_at)),
    }));
  });

function timeAgo(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60_000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  const weeks = Math.floor(days / 7);
  if (mins < 60) return mins <= 1 ? "Just now" : `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  return `${weeks}w ago`;
}
