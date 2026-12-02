import assert from "node:assert/strict";
import { mock, test } from "node:test";

interface FakeStack {
  id: string;
  user_id: string;
  name: string;
  contribution_frequency: "daily" | "weekly" | "monthly";
  scheduled_contribution_amount_sats: number;
  scheduled_contribution_day: number | null;
  contribution_reminders_enabled: boolean;
  push_token: null;
  current_sats: number;
  goal_sats: number;
}

interface FakeOccurrence {
  id: string;
  vault_id: string;
  user_id: string;
  scheduled_date: string;
  planned_amount_sats: number;
  actual_amount_sats: number | null;
  status: "pending" | "completed" | "skipped" | "failed";
  created_at: string;
  updated_at: string;
  notification_id?: string;
}

interface FakeState {
  stacks: FakeStack[];
  occurrences: FakeOccurrence[];
  notifications: Array<{
    id: string;
    user_id: string;
    kind: string;
    title: string;
    body: string;
    data: Record<string, string | number>;
  }>;
  externalFundingCalls: string[];
}

let activeState: FakeState | null = null;
let nextId = 1;
const seenSql: string[] = [];

function makeState(): FakeState {
  return {
    stacks: [
      {
        id: "daily-stack", user_id: "user-1", name: "School Fees",
        contribution_frequency: "daily", scheduled_contribution_amount_sats: 1_000,
        scheduled_contribution_day: null, contribution_reminders_enabled: true,
        push_token: null, current_sats: 0, goal_sats: 10_000,
      },
      {
        id: "weekly-stack", user_id: "user-1", name: "Rent Fund",
        contribution_frequency: "weekly", scheduled_contribution_amount_sats: 2_000,
        scheduled_contribution_day: 5, contribution_reminders_enabled: true,
        push_token: null, current_sats: 0, goal_sats: 20_000,
      },
      {
        id: "monthly-stack", user_id: "user-1", name: "Travel Fund",
        contribution_frequency: "monthly", scheduled_contribution_amount_sats: 3_000,
        scheduled_contribution_day: 27, contribution_reminders_enabled: true,
        push_token: null, current_sats: 0, goal_sats: 30_000,
      },
      {
        id: "disabled-stack", user_id: "user-1", name: "Disabled Reminders",
        contribution_frequency: "daily", scheduled_contribution_amount_sats: 4_000,
        scheduled_contribution_day: null, contribution_reminders_enabled: false,
        push_token: null, current_sats: 0, goal_sats: 40_000,
      },
      {
        id: "wrong-weekday-stack", user_id: "user-1", name: "Thursday Plan",
        contribution_frequency: "weekly", scheduled_contribution_amount_sats: 5_000,
        scheduled_contribution_day: 4, contribution_reminders_enabled: true,
        push_token: null, current_sats: 0, goal_sats: 50_000,
      },
    ],
    occurrences: [],
    notifications: [],
    externalFundingCalls: [],
  };
}

function requireState(): FakeState {
  if (!activeState) throw new Error("Fake scheduler state is not initialized");
  return activeState;
}

function findOccurrence(id: string) {
  return requireState().occurrences.find((item) => item.id === id);
}

function fakeDb(state: FakeState) {
  return {
    async queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      seenSql.push(sql);
      if (sql.startsWith("INSERT INTO scheduled_contributions")) {
        const [vaultId, userId, date, amount] = params as [string, string, string, number];
        const duplicate = state.occurrences.some(
          (item) => item.vault_id === vaultId && item.scheduled_date === date,
        );
        if (duplicate) return null;
        const occurrence: FakeOccurrence = {
          id: `occurrence-${nextId++}`,
          vault_id: vaultId,
          user_id: userId,
          scheduled_date: date,
          planned_amount_sats: amount,
          actual_amount_sats: null,
          status: "pending",
          created_at: "2026-11-27T07:00:00.000Z",
          updated_at: "2026-11-27T07:00:00.000Z",
        };
        state.occurrences.push(occurrence);
        return { id: occurrence.id } as T;
      }
      if (sql.startsWith("INSERT INTO notifications")) {
        const [userId, title, body, rawData] = params as [string, string, string, string];
        const notification = {
          id: `notification-${nextId++}`,
          user_id: userId,
          kind: "stack_reminder",
          title,
          body,
          data: JSON.parse(rawData) as Record<string, string | number>,
        };
        state.notifications.push(notification);
        return { id: notification.id } as T;
      }
      if (sql.startsWith("UPDATE scheduled_contributions sc")) {
        const occurrence = findOccurrence(String(params[0]));
        if (!occurrence || occurrence.user_id !== params[1] || occurrence.status !== "pending") return null;
        occurrence.status = "skipped";
        occurrence.updated_at = new Date().toISOString();
        return { id: occurrence.id } as T;
      }
      if (sql.startsWith("SELECT status FROM scheduled_contributions")) {
        const occurrence = findOccurrence(String(params[0]));
        return occurrence?.user_id === params[1]
          ? { status: occurrence.status } as T
          : null;
      }
      if (sql.startsWith("SELECT sc.id")) {
        const occurrence = findOccurrence(String(params[0]));
        return occurrence?.user_id === params[1]
          && occurrence.vault_id === params[2]
          && occurrence.status === "pending"
          ? { id: occurrence.id } as T
          : null;
      }
      throw new Error(`Unexpected queryOne: ${sql}`);
    },
    async execute(sql: string, params: unknown[] = []): Promise<void> {
      seenSql.push(sql);
      if (sql.startsWith("UPDATE scheduled_contributions SET notification_id=")) {
        const occurrence = findOccurrence(String(params[1]));
        if (occurrence) occurrence.notification_id = String(params[0]);
        return;
      }
      if (sql.startsWith("UPDATE scheduled_contributions")) {
        const occurrence = findOccurrence(String(params.at(-1)));
        if (!occurrence) return;
        if (sql.includes("SET status='completed'")) {
          occurrence.status = "completed";
          occurrence.actual_amount_sats = Number(params[0]);
        } else if (sql.includes("SET status='failed'")) {
          occurrence.status = "failed";
        }
        occurrence.updated_at = new Date().toISOString();
        return;
      }
      if (/UPDATE wallets|UPDATE vaults SET current_sats|INSERT INTO transactions|DELETE FROM/i.test(sql)) {
        state.externalFundingCalls.push(sql);
      }
      throw new Error(`Unexpected execute: ${sql}`);
    },
  };
}

mock.module("../src/lib/db/index.server.ts", {
  namedExports: {
    query: async function query<T>(sql: string, _params: unknown[] = []): Promise<T[]> {
      seenSql.push(sql);
      if (sql.includes("FROM vaults v")) {
        return requireState().stacks.filter(
          (stack) => stack.contribution_reminders_enabled && stack.current_sats < stack.goal_sats,
        ) as unknown as T[];
      }
      if (sql.includes("FROM scheduled_contributions")) {
        return requireState().occurrences as T[];
      }
      return [];
    },
    queryOne: async function queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      return fakeDb(requireState()).queryOne<T>(sql, params);
    },
    execute: async (sql: string, params: unknown[] = []) =>
      fakeDb(requireState()).execute(sql, params),
    withTransaction: async function withTransaction<T>(callback: (db: ReturnType<typeof fakeDb>) => Promise<T>) {
      return callback(fakeDb(requireState()));
    },
  },
});

const scheduler = await import("../src/lib/api/stack-contributions.server.ts");
const DUE_FRIDAY = new Date("2026-11-27T07:00:00.000Z");

test("daily, weekly, and monthly Stack occurrences create personalized reminders once", async () => {
  activeState = makeState();
  seenSql.length = 0;
  const state = requireState();

  const firstPass = await scheduler.runStackReminderScheduler(DUE_FRIDAY);
  const duplicatePass = await scheduler.runStackReminderScheduler(DUE_FRIDAY);

  assert.equal(firstPass, 3);
  assert.equal(duplicatePass, 0);
  assert.equal(state.occurrences.length, 3);
  assert.equal(state.notifications.length, 3);
  assert.equal(new Set(state.occurrences.map((item) => `${item.vault_id}:${item.scheduled_date}`)).size, 3);
  assert.deepEqual(
    state.notifications.map(({ title }) => title),
    ["Your Stack Day", "Your Stack Day", "Your Stack Day"],
  );
  assert.ok(state.notifications.some((item) =>
    item.body.includes("your School Fees Stack")
    && item.body.includes("1,000 sats")
    && item.data.amountSats === 1_000
  ));
  assert.ok(state.notifications.some((item) =>
    item.body.includes("your Rent Fund Stack") && item.data.amountSats === 2_000
  ));
  assert.ok(state.notifications.some((item) =>
    item.body.includes("your Travel Fund Stack") && item.data.amountSats === 3_000
  ));
  assert.equal(state.occurrences.every((item) => item.status === "pending"), true);
  assert.equal(state.stacks.every((item) => item.current_sats === 0), true);
  assert.deepEqual(state.externalFundingCalls, []);
  assert.equal(seenSql.some((sql) => /INSERT INTO transactions|UPDATE wallets|UPDATE vaults SET current_sats/i.test(sql)), false);
});

test("skip, ignore, confirmed custom amount, and failed deposit remain separate outcomes", async () => {
  activeState = makeState();
  await scheduler.runStackReminderScheduler(DUE_FRIDAY);
  const state = requireState();
  const originalBalances = state.stacks.map((stack) => stack.current_sats);
  const [daily, weekly, monthly] = state.occurrences;
  assert.ok(daily && weekly && monthly);

  await scheduler.skipScheduledContribution(daily.id, "user-1");
  await scheduler.markScheduledContributionCompleted(weekly.id, 2_750);
  await scheduler.markScheduledContributionFailed(monthly.id);

  assert.equal(findOccurrence(daily.id)?.status, "skipped");
  assert.equal(findOccurrence(weekly.id)?.status, "completed");
  assert.equal(findOccurrence(weekly.id)?.actual_amount_sats, 2_750);
  assert.equal(findOccurrence(monthly.id)?.status, "failed");
  assert.equal(state.occurrences[0]?.status, "skipped");
  assert.deepEqual(state.stacks.map((stack) => stack.current_sats), originalBalances);
  assert.deepEqual(state.externalFundingCalls, []);
});

test("ignored reminders remain pending and disabled reminders create no occurrence", async () => {
  activeState = makeState();
  const state = requireState();
  await scheduler.runStackReminderScheduler(DUE_FRIDAY);

  const ignored = state.occurrences.find((item) => item.vault_id === "weekly-stack");
  assert.ok(ignored);
  assert.equal(ignored.status, "pending");
  assert.equal(state.occurrences.some((item) => item.vault_id === "disabled-stack"), false);
  assert.equal(state.notifications.some((item) => item.body.includes("Disabled Reminders")), false);
});
