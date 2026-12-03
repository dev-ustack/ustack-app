import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

let emailFails = false;
let sentEmails: unknown[][] = [];
let queued: { channel: string; notification_id: string; status: string; attempt_count: number }[] = [];
let attempts: { id: string; status: string }[] = [];
let occurrenceExists = false;
let mutationSql: string[] = [];
let frequency = "daily";
let day: number | null = null;

const db = {
  async query(sql: string): Promise<any[]> {
    if (sql.includes("FROM vaults")) return [{
      id: "vault", user_id: "user", name: "School Fees", contribution_frequency: frequency,
      scheduled_contribution_amount_sats: 10000, scheduled_contribution_day: day, push_token: null,
    }];
    assert.match(sql, /o.channel='email'/);
    assert.match(sql, /FOR UPDATE OF o SKIP LOCKED/);
    assert.match(sql, /attempt_count<10/);
    assert.match(sql, /INTERVAL '23 hours'/);
    return queued.filter(r => r.channel === "email" && r.status !== "accepted").map(r => ({
      ...r, title: "Your Stack Day", body: "School Fees: 10,000 sats", email: "test@example.invalid",
    }));
  },
  async queryOne(sql: string, params: unknown[]): Promise<any> {
    if (sql.includes("INSERT INTO scheduled_contributions")) {
      assert.match(sql, /ON CONFLICT \(vault_id, scheduled_date\) DO NOTHING/);
      if (occurrenceExists) return null;
      occurrenceExists = true;
      return { id: "occurrence" };
    }
    if (sql.includes("INSERT INTO notifications")) {
      assert.match(String(params[2]), /School Fees/);
      assert.match(String(params[2]), /10,000 sats/);
      return { id: "notification" };
    }
    assert.match(sql, /INSERT INTO notification_delivery_attempts/);
    const attempt = { id: `attempt-${attempts.length}`, status: "sending" };
    attempts.push(attempt);
    return attempt;
  },
  async execute(sql: string, params: unknown[]) {
    mutationSql.push(sql);
    if (sql.includes("INSERT INTO price_shield_push_outbox")) {
      assert.match(sql, /'push'/);
      assert.match(sql, /'email'/);
      for (const channel of ["push", "email"]) {
        if (!queued.some(q => q.channel === channel && q.notification_id === params[0]))
          queued.push({ channel, notification_id: String(params[0]), status: "pending", attempt_count: 0 });
      }
    } else if (sql.includes("UPDATE notification_delivery_attempts")) {
      attempts.find(a => a.id === params[0])!.status = String(params[1]);
    } else if (sql.includes("UPDATE price_shield_push_outbox")) {
      const row = queued.find(q => q.channel === "email" && q.notification_id === params[0])!;
      if (sql.includes("status='sending',")) {
        row.status = "sending";
        row.attempt_count = Number(params[1]);
      } else {
        assert.match(sql, /attempt_count=\$5/);
        row.status = String(params[1]);
      }
    } else assert.match(sql, /UPDATE scheduled_contributions/);
  },
};
mock.module("../src/lib/db/index.server.ts", {
  namedExports: {
    ...db, withTransaction: async (fn: (tx: typeof db) => Promise<unknown>) => fn(db),
  },
});
mock.module("../src/lib/api/resend.server.ts", {
  namedExports: {
    sendAlertEmail: async (...args: unknown[]) => {
      sentEmails.push(args);
      if (emailFails) throw new Error("Provider unavailable");
      return "provider-message";
    },
  },
});
const { runStackReminderScheduler, sendExpoPush } = await import("../src/lib/api/stack-contributions.server.ts");
const { deliverPendingAlertEmails } = await import("../src/lib/api/alert-email.server.ts");
const realFetch = globalThis.fetch;
beforeEach(() => {
  emailFails = false; sentEmails = []; queued = []; attempts = [];
  occurrenceExists = false; mutationSql = []; frequency = "daily"; day = null;
});
afterEach(() => { globalThis.fetch = realFetch; });

for (const schedule of [
  { frequency: "daily", day: null },
  { frequency: "weekly", day: 4 },
  { frequency: "monthly", day: 3 },
]) {
  test(`${schedule.frequency} reminder queues push and email once without changing balances`, async () => {
    frequency = schedule.frequency; day = schedule.day;
    const now = new Date("2026-12-03T10:00:00Z");
    assert.equal(await runStackReminderScheduler(now), 1);
    assert.equal(await runStackReminderScheduler(now), 0);
    assert.deepEqual(queued.map(q => q.channel), ["push", "email"]);
    assert.equal(await deliverPendingAlertEmails(), 1);
    assert.equal(await deliverPendingAlertEmails(), 0);
    assert.equal(sentEmails.length, 1);
    assert.equal(attempts[0].status, "accepted");
    assert.ok(mutationSql.every(sql => !/UPDATE vaults|INSERT INTO transactions|ledger/i.test(sql)));
  });
}
test("email failure retries independently of push with the same idempotency identifier", async () => {
  queued = [
    { channel: "push", notification_id: "notification", status: "accepted", attempt_count: 1 },
    { channel: "email", notification_id: "notification", status: "pending", attempt_count: 0 },
  ];
  emailFails = true;
  await deliverPendingAlertEmails();
  assert.equal(queued[1].status, "failed");
  emailFails = false;
  await deliverPendingAlertEmails();
  assert.equal(queued[0].status, "accepted");
  assert.equal(queued[1].status, "accepted");
  assert.equal(sentEmails[0][3], sentEmails[1][3]);
  assert.deepEqual(attempts.map(a => a.status), ["failed", "accepted"]);
});
for (const array of [false, true]) {
  test(`Expo ${array ? "array" : "object"} ticket is accepted`, async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({
      data: array ? [{ status: "ok", id: "ticket" }] : { status: "ok", id: "ticket" },
    }), { status: 200 });
    assert.equal((await sendExpoPush("ExpoPushToken[test_token]", "Title", "Body", {})).accepted, true);
  });
}
test("invalid native tokens never go to Expo; provider rejection is not accepted", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ data: { status: "error", details: { error: "DeviceNotRegistered" } } }));
  };
  assert.equal((await sendExpoPush("native-device-token", "Title", "Body", {})).accepted, false);
  assert.equal(calls, 0);
  const result = await sendExpoPush("ExponentPushToken[test_token]", "Title", "Body", {});
  assert.equal(result.accepted, false);
  assert.equal(result.error, "DeviceNotRegistered");
});
