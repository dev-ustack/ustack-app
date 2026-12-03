import { execute, query, queryOne, withTransaction } from "../db/index.server.ts";
import {
  isStackScheduleDue,
  type StackContributionFrequency,
} from "../stack-schedule.ts";

const REMINDER_INTERVAL_MS = Number(process.env.STACK_REMINDER_INTERVAL_MS ?? "60000");

interface ScheduledStack {
  id: string;
  user_id: string;
  name: string;
  contribution_frequency: StackContributionFrequency;
  scheduled_contribution_amount_sats: string | number;
  scheduled_contribution_day: number | null;
  push_token: string | null;
}

export interface ScheduledContribution {
  id: string;
  vault_id: string;
  scheduled_date: string;
  planned_amount_sats: string | number;
  actual_amount_sats: string | number | null;
  status: "pending" | "completed" | "skipped" | "failed";
  created_at: string;
  updated_at: string;
}

export async function validateScheduledContribution(
  contributionId: string,
  userId: string,
  vaultId: string,
): Promise<void> {
  const occurrence = await queryOne<{ id: string }>(
    `SELECT sc.id
     FROM scheduled_contributions sc
     JOIN vaults v ON v.id=sc.vault_id
     WHERE sc.id=$1 AND sc.user_id=$2 AND sc.vault_id=$3
       AND sc.status='pending' AND v.vault_type='stack' AND v.status='active'
       AND NOT EXISTS (
         SELECT 1 FROM transactions t
         WHERE t.scheduled_contribution_id=sc.id
       )`,
    [contributionId, userId, vaultId],
  );
  if (!occurrence) {
    throw new Error("Scheduled contribution is no longer available");
  }
}

export async function markScheduledContributionCompleted(
  contributionId: string | null,
  amountSats: number,
): Promise<void> {
  if (!contributionId) return;
  await execute(
    `UPDATE scheduled_contributions
     SET status='completed', actual_amount_sats=$1, updated_at=NOW()
     WHERE id=$2 AND status='pending'`,
    [amountSats, contributionId],
  );
}

export async function markScheduledContributionFailed(
  contributionId: string | null,
): Promise<void> {
  if (!contributionId) return;
  await execute(
    `UPDATE scheduled_contributions
     SET status='failed', updated_at=NOW()
     WHERE id=$1 AND status='pending'`,
    [contributionId],
  );
}

export async function skipScheduledContribution(
  contributionId: string,
  userId: string,
): Promise<void> {
  const skipped = await queryOne<{ id: string }>(
    `UPDATE scheduled_contributions sc
     SET status='skipped', updated_at=NOW()
     WHERE sc.id=$1 AND sc.user_id=$2 AND sc.status='pending'
       AND NOT EXISTS (
         SELECT 1 FROM transactions t
         WHERE t.scheduled_contribution_id=sc.id
       )
     RETURNING sc.id`,
    [contributionId, userId],
  );
  if (skipped) return;

  const existing = await queryOne<{ status: string }>(
    `SELECT status FROM scheduled_contributions WHERE id=$1 AND user_id=$2`,
    [contributionId, userId],
  );
  if (!existing) throw new Error("Scheduled contribution not found");
  throw new Error("This scheduled contribution is no longer pending");
}

export async function getScheduledContributions(
  userId: string,
  vaultId: string,
  limit = 30,
): Promise<ScheduledContribution[]> {
  return query<ScheduledContribution>(
    `SELECT id, vault_id, scheduled_date, planned_amount_sats,
            actual_amount_sats, status, created_at, updated_at
     FROM scheduled_contributions
     WHERE user_id=$1 AND vault_id=$2
     ORDER BY scheduled_date DESC, created_at DESC
     LIMIT $3`,
    [userId, vaultId, limit],
  );
}

export async function sendExpoPush(token: string, title: string, body: string, data: object): Promise<{
  accepted: boolean;
  httpStatus?: number;
  error?: string;
}> {
  if (!/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token)) {
    return { accepted: false, error: "Invalid Expo push token" };
  }
  try {
    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: token,
        title,
        body,
        data,
        sound: "default",
        priority: "high",
        channelId: "default",
      }),
    });
    const result = await response.json().catch(() => null) as {
      data?: { status?: string; message?: string; details?: { error?: string } } |
        { status?: string; message?: string; details?: { error?: string } }[];
    } | null;
    const ticket = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const accepted = response.ok && ticket?.status === "ok";
    return {
      accepted,
      httpStatus: response.status,
      ...(!accepted ? { error: ticket?.details?.error ?? ticket?.message ?? `Expo HTTP ${response.status}` } : {}),
    };
  } catch (error) {
    console.warn("[push] Delivery failed; in-app notification is retained:", error);
    return { accepted: false, error: error instanceof Error ? error.message : "Push request failed" };
  }
}

export async function runStackReminderScheduler(now = new Date()): Promise<number> {
  const stacks = await query<ScheduledStack>(
    `SELECT v.id, v.user_id, v.name, v.contribution_frequency,
            v.scheduled_contribution_amount_sats, v.scheduled_contribution_day,
            p.push_token
     FROM vaults v
     LEFT JOIN profiles p ON p.user_id=v.user_id
     WHERE v.vault_type='stack' AND v.status='active'
       AND v.contribution_reminders_enabled=true
       AND v.contribution_frequency IS NOT NULL
       AND v.scheduled_contribution_amount_sats > 0
       AND v.current_sats < v.goal_sats`,
  );

  let createdCount = 0;
  for (const stack of stacks) {
    if (!isStackScheduleDue(now, stack.contribution_frequency, stack.scheduled_contribution_day)) {
      continue;
    }
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Lusaka",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    const plannedAmount = Number(stack.scheduled_contribution_amount_sats);
    const title = "Your Stack Day";
    const body = `Today is your scheduled top-up day for your ${stack.name} Stack.\n\nYour planned contribution is ${plannedAmount.toLocaleString()} sats.\n\nWould you like to add to your Stack?`;

    const created = await withTransaction(async (db) => {
      const occurrence = await db.queryOne<{ id: string }>(
        `INSERT INTO scheduled_contributions(
           vault_id, user_id, scheduled_date, planned_amount_sats, status
         )
         VALUES($1,$2,$3,$4,'pending')
         ON CONFLICT (vault_id, scheduled_date) DO NOTHING
         RETURNING id`,
        [stack.id, stack.user_id, date, plannedAmount],
      );
      if (!occurrence) return null;

      const data = {
        type: "stack_reminder",
        scheduledContributionId: occurrence.id,
        vaultId: stack.id,
        amountSats: plannedAmount,
      };
      const notification = await db.queryOne<{ id: string }>(
        `INSERT INTO notifications(user_id,kind,title,body,data)
         VALUES($1,'stack_reminder',$2,$3,$4::jsonb)
         RETURNING id`,
        [stack.user_id, title, body, JSON.stringify(data)],
      );
      if (notification) {
        await db.execute(
          `UPDATE scheduled_contributions SET notification_id=$1 WHERE id=$2`,
          [notification.id, occurrence.id],
        );
        await db.execute(
          `INSERT INTO price_shield_push_outbox(notification_id,user_id,channel)
           VALUES($1,$2,'push'),($1,$2,'email')
           ON CONFLICT(notification_id,channel) DO NOTHING`,
          [notification.id, stack.user_id],
        );
      }
      return { id: occurrence.id, data };
    });

    if (!created) continue;
    createdCount++;
  }
  return createdCount;
}

let schedulerStarted = false;
let schedulerRunning = false;

export async function runStackReminderSchedulerSafely(now = new Date()): Promise<number> {
  if (schedulerRunning) return 0;
  schedulerRunning = true;
  try {
    return await runStackReminderScheduler(now);
  } catch (error) {
    console.error("[stack-reminders] Scheduler pass failed:", error);
    return 0;
  } finally {
    schedulerRunning = false;
  }
}

export function startStackReminderScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  console.log(`[stack-reminders] Starting — checking due Stack reminders every ${REMINDER_INTERVAL_MS}ms`);
  void runStackReminderSchedulerSafely();
  setInterval(() => void runStackReminderSchedulerSafely(), REMINDER_INTERVAL_MS);
}
