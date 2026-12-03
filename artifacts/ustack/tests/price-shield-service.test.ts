import assert from "node:assert/strict";
import { mock, test } from "node:test";

const state = {
  config: { downside_threshold_pct: 5, recovery_threshold_pct: 4, is_armed: true, active_event_id: null as string | null },
  events: [] as string[],
  associations: new Set<string>(),
  notifications: [] as unknown[][],
  outbox: [] as { notification_id: string; user_id: string; attempt_count: number; status: string }[],
  audit: [] as { action: string; params: unknown[] }[],
  vaults: [
    { id: "a", user_id: "owner", name: "School", vault_type: "stack", created_at: "2026-12-01T09:00:00Z", current_sats: 10_000, enabled: true, push_token: "token" },
    { id: "b", user_id: "owner", name: "Future", vault_type: "stack", created_at: "2026-12-01T15:00:00Z", current_sats: 20_000, enabled: true, push_token: "token" },
    { id: "zero", user_id: "owner", name: "Empty", vault_type: "stack", current_sats: 0, enabled: true, push_token: "token" },
    { id: "off", user_id: "owner", name: "Off", vault_type: "stack", current_sats: 1000, enabled: false, push_token: "token" },
  ],
};
let pushCount = 0;
let failNotification = false;
let attemptSerial = 0;
let nextPushAccepted = true;
const db = {
  async queryOne(sql: string, params: unknown[] = []): Promise<any> {
    if (sql.includes("SELECT downside_threshold_pct")) return { ...state.config };
    if (sql.includes("SELECT id FROM price_shield_config")) {
      return state.config.active_event_id === params[0] ? { id: 1 } : null;
    }
    if (sql.includes("SELECT current_sats FROM vaults")) {
      return state.vaults.find(v => v.id === params[0] && v.enabled && v.current_sats > 0) ?? null;
    }
    if (sql.includes("INSERT INTO price_shield_market_events")) {
      const id = `event-${state.events.length + 1}`;
      state.events.push(id);
      return { id };
    }
    if (sql.includes("INSERT INTO price_shield_event_vaults")) {
      const key = `${params[0]}:${params[1]}`;
      if (state.associations.has(key)) return null;
      state.associations.add(key);
      return { id: key };
    }
    if (sql.includes("INSERT INTO notifications")) {
      if (failNotification) throw new Error("notification insert failed");
      state.notifications.push(params);
      return { id: `notification-${state.notifications.length}` };
    }
    if (sql.includes("UPDATE price_shield_event_vaults SET status")) {
      const key = `${params[1]}:${params[2]}`;
      return params[0] === "owner" && state.associations.has(key) ? { id: "ack", notification_id: `notification-${state.notifications.findIndex(n => n[0] === params[0]) + 1}` } : null;
    }
    if (sql.includes("SELECT id FROM price_shield_event_vaults")) {
      return params[0] === "owner" && state.associations.has(`${params[1]}:${params[2]}`) ? { id: "ack" } : null;
    }
    if (sql.includes("SELECT id,notification_id FROM price_shield_event_vaults")) {
      const key = `${params[1]}:${params[2]}`;
      return params[0] === "owner" && state.associations.has(key)
        ? { id: key, notification_id: `notification-${state.notifications.findIndex(n => n[0] === params[0]) + 1}` }
        : null;
    }
    if (sql.includes("SELECT id FROM price_shield_audit")) {
      return state.audit.some(a => a.action === "review_opened") ? { id: "review" } : null;
    }
    if (sql.includes("SELECT id FROM transactions")) return null;
    if (sql.includes("WITH attempt AS")) {
      const id = `attempt-${++attemptSerial}`;
      state.audit.push({ action: "push_attempted", params });
      return { id };
    }
    throw new Error(`Unexpected query ${sql}`);
  },
  async query(sql: string): Promise<any[]> {
    if (!sql.includes("FROM price_shield_push_outbox")) throw new Error(`Unexpected transaction query ${sql}`);
    return state.outbox.filter(o => o.status === "pending" || o.status === "failed")
      .map(o => {
        const notification = state.notifications[Number(o.notification_id.split("-")[1]) - 1];
        o.status = "sending";
        o.attempt_count++;
        return {
          ...o, title: notification[1], body: notification[2],
          data: JSON.parse(String(notification[3])), push_token: "token",
        };
      });
  },
  async execute(sql: string, params: unknown[] = []) {
    if (sql.includes("INSERT INTO price_shield_config")) return;
    if (sql.includes("SET last_observed_at=")) return;
    if (sql.includes("INSERT INTO price_shield_push_outbox")) {
      state.outbox.push({ notification_id: String(params[0]), user_id: String(params[1]), attempt_count: 0, status: "pending" });
      return;
    }
    if (sql.includes("INSERT INTO price_shield_audit")) {
      const knownActions = ["notification_created", "keep_btc", "review_opened", "review_cancelled", "push_attempted", "push_accepted", "push_failed", "conversion_failed"];
      const action = sql.match(/'((?:notification_created|keep_btc|review_opened|review_cancelled|push_attempted|push_accepted|push_failed|conversion_failed))'/)?.[1]
        ?? String(params.find(value => typeof value === "string" && knownActions.includes(value)) ?? "");
      state.audit.push({ action, params });
      return;
    }
    if (sql.includes("UPDATE price_shield_push_outbox")) {
      const row = state.outbox.find(o => o.notification_id === params[0]);
      if (row) row.status = sql.includes("SET status='sending'") ? "sending" : String(params[1]);
      return;
    }
    if (sql.includes("is_armed=TRUE")) Object.assign(state.config, { is_armed: true, active_event_id: null });
    else if (sql.includes("is_armed=FALSE")) Object.assign(state.config, { is_armed: false, active_event_id: params[0] });
    else if (sql.includes("UPDATE price_shield_market_events") || sql.includes("notification_id=")) return;
    else throw new Error(`Unsafe or unexpected mutation: ${sql}`);
  },
};
mock.module("../src/lib/db/index.server.ts", {
  namedExports: {
      query: async (sql: string) => sql.includes("FROM vaults")
        ? state.vaults.filter(v => v.enabled && v.current_sats > 0)
        : [],
    queryOne: db.queryOne,
    execute: db.execute,
    withTransaction: async (fn: (tx: typeof db) => Promise<unknown>) => {
      const backup = structuredClone(state);
      try { return await fn(db); }
      catch (error) { Object.assign(state, backup); throw error; }
    },
  },
});
mock.module("../src/lib/api/stack-contributions.server.ts", {
  namedExports: {
    sendExpoPush: async () => {
      pushCount++;
      return nextPushAccepted ? { accepted: true, httpStatus: 200 } : { accepted: false, httpStatus: 503, error: "temporary provider error" };
    },
  },
});
const {
  evaluatePriceShield, acknowledgePriceShieldAlert, recordPriceShieldUserAction,
  recordConfirmedPriceShieldConversion, recordFailedPriceShieldConversion,
  deliverPendingPriceShieldPushes, fetchBlinkPriceSnapshot,
} =
  await import("../src/lib/api/price-shield.server.ts");
const snapshot = (change24hPct: number | null) => ({
  priceUsd: 100_000 * (1 + (change24hPct ?? 0) / 100), priceZmw: 2_375_000, change24hPct,
  referencePriceUsd: 100_000, referenceAt: new Date(Date.now()-86_400_000).toISOString(), observedAt: new Date().toISOString(),
});

test("market alerts are per-vault, idempotent, rearmed, and never mutate balances", async () => {
  const balances = state.vaults.map(v => v.current_sats);
  await evaluatePriceShield(snapshot(5));
  await evaluatePriceShield(snapshot(null));
  assert.equal(state.events.length, 0);
  await evaluatePriceShield(snapshot(-5.4));
  await deliverPendingPriceShieldPushes();
  await evaluatePriceShield(snapshot(-6));
  await deliverPendingPriceShieldPushes();
  assert.equal(state.events.length, 1);
  assert.equal(state.notifications.length, 2);
  assert.equal(pushCount, 2);
  assert.equal(state.audit.filter(a => a.action === "push_attempted").length, 2);
  assert.equal(state.audit.filter(a => a.action === "push_accepted").length, 2);
  assert.match(String(state.notifications[0][2]), /School Stack/);
  assert.match(String(state.notifications[0][2]), /K237.50/);
  assert.match(String(state.notifications[1][2]), /20,000 sats/);
  assert.equal(await acknowledgePriceShieldAlert("other", "event-1", "a"), false);
  assert.equal(await acknowledgePriceShieldAlert("owner", "event-1", "a"), true);
  assert.equal(await recordPriceShieldUserAction("owner", "event-1", "a", "review_opened"), true);
  assert.equal(await recordPriceShieldUserAction("owner", "event-1", "a", "review_cancelled"), true);
  assert.equal(state.audit.some(a => a.action === "keep_btc"), true);
  assert.equal(state.audit.some(a => a.action === "review_opened"), true);
  assert.equal(state.audit.some(a => a.action === "review_cancelled"), true);
  assert.equal(state.vaults[0].enabled, true);
  state.vaults[3].enabled = true;
  state.vaults[2].current_sats = 500; // A deposit while the event is active joins the same event.
  state.vaults.push({
    id: "created-during-event", user_id: "owner", name: "New Goal", vault_type: "stack",
    created_at: "2026-12-02T12:00:00Z", current_sats: 300, enabled: true, push_token: "token",
  });
  await evaluatePriceShield(snapshot(-4.5));
  await deliverPendingPriceShieldPushes();
  assert.equal(state.notifications.length, 5, "new, enabled and newly funded vaults join the active event once");
  await evaluatePriceShield(snapshot(-4));
  assert.equal(state.config.is_armed, false);
  await evaluatePriceShield(snapshot(-3.9));
  assert.equal(state.config.is_armed, true);
  await evaluatePriceShield(snapshot(-5));
  await deliverPendingPriceShieldPushes();
  assert.equal(state.events.length, 2);
  assert.equal(state.notifications.length, 10);
  assert.equal(pushCount, 10);
  assert.deepEqual(
    state.vaults.slice(0, balances.length).map(v => v.current_sats),
    balances.map((balance, i) => i === 2 ? 500 : balance),
  );
  assert.equal(state.vaults[4].current_sats, 300, "market moves do not change the new Stack balance");
});

test("a failed notification insert rolls back its association for safe retry", async () => {
  state.vaults.push({ id: "new", user_id: "owner", name: "New", vault_type: "stack", current_sats: 200, enabled: true, push_token: "token" });
  failNotification = true;
  await assert.rejects(() => evaluatePriceShield(snapshot(-6)), /notification insert failed/);
  assert.equal(state.associations.has("event-2:new"), false);
  failNotification = false;
  await evaluatePriceShield(snapshot(-6));
  assert.equal(state.associations.has("event-2:new"), true);
});

test("a restarted evaluator reuses the persisted active event without duplicating alerts", async () => {
  const activeEventId = state.config.active_event_id;
  assert.ok(activeEventId);
  const eventCount = state.events.length;
  const notificationCount = state.notifications.length;
  // The service holds no active-event state in memory; a fresh loop invocation
  // reads the same persisted config and event association rows after restart.
  await evaluatePriceShield(snapshot(-5.8));
  assert.equal(state.config.active_event_id, activeEventId);
  assert.equal(state.events.length, eventCount);
  assert.equal(state.notifications.length, notificationCount);
});

test("push failures are audited and retried from the durable outbox", async () => {
  const before = state.notifications.length;
  const balances = state.vaults.map(v => v.current_sats);
  state.vaults.push({ id: "retry", user_id: "owner", name: "Retry", vault_type: "stack", current_sats: 300, enabled: true, push_token: "token" });
  await evaluatePriceShield(snapshot(-6));
  const notificationId = `notification-${before + 1}`;
  const outbox = state.outbox.find(row => row.notification_id === notificationId)!;
  assert.ok(outbox);
  nextPushAccepted = false;
  await deliverPendingPriceShieldPushes();
  assert.equal(outbox.status, "failed");
  assert.ok(state.audit.some(a => a.action === "push_failed"));
  nextPushAccepted = true;
  await deliverPendingPriceShieldPushes();
  assert.equal(outbox.status, "accepted");
  assert.ok(state.audit.some(a => a.action === "push_accepted"));
  assert.deepEqual(state.vaults.map(v => v.current_sats), balances.concat(300));
});

test("conversion audit requires a real confirmed per-vault transaction", async () => {
  await assert.rejects(
    () => recordConfirmedPriceShieldConversion("owner", "event-1", "a", "fake-transaction"),
    /confirmed per-vault conversion transaction/,
  );
  await recordFailedPriceShieldConversion(
    "owner", "event-1", "a", "00000000-0000-4000-8000-000000000001", "provider_rejected",
  );
  assert.ok(state.audit.some(a => a.action === "conversion_failed"));
});

test("Blink response parsing verifies currency units, rolling history and timestamps", async () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const timestamp = now.getTime() / 1000;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ data: {
    realtimePrice: { timestamp, denominatorCurrency: "USD", btcSatPrice: { base: 94600, offset: 6 } },
    realtimePriceZmw: { timestamp, denominatorCurrency: "ZMW", btcSatPrice: { base: 2375000, offset: 6 } },
    btcPriceList: [{ timestamp: timestamp - 86400, price: { base: 10_000_000, offset: 0, currencyUnit: "USDCENT" } }],
    currencyConversionEstimation: { btcSatAmount: 42, timestamp },
  } }));
  try {
    const result = await fetchBlinkPriceSnapshot(now);
    assert.equal(result.priceUsd, 94600);
    assert.equal(result.priceZmw, 2375000);
    assert.equal(result.change24hPct, -5.4);
    await assert.rejects(() => fetchBlinkPriceSnapshot(new Date(now.getTime() + 11 * 60000)), /stale/);
    const beforeInvalidUnit = state.events.length;
    globalThis.fetch = async () => new Response(JSON.stringify({ data: {
      realtimePrice: { timestamp, denominatorCurrency: "USD", btcSatPrice: { base: 94600, offset: 6 } },
      realtimePriceZmw: { timestamp, denominatorCurrency: "ZMW", btcSatPrice: { base: 2375000, offset: 6 } },
      btcPriceList: [{ timestamp: timestamp - 86400, price: { base: 100000, offset: 2, currencyUnit: "EURCENT" } }],
      currencyConversionEstimation: { btcSatAmount: 42, timestamp },
    } }));
    const invalidUnit = await fetchBlinkPriceSnapshot(now);
    assert.equal(invalidUnit.change24hPct, null);
    await evaluatePriceShield(invalidUnit);
    assert.equal(state.events.length, beforeInvalidUnit, "wrong historical currency units cannot trigger alerts");
    const beforeEvents = state.events.length;
    globalThis.fetch = async () => new Response("unavailable", { status: 503 });
    await assert.rejects(() => fetchBlinkPriceSnapshot(now), /503/);
    assert.equal(state.events.length, beforeEvents, "API failure has no path to event creation");
  } finally { globalThis.fetch = realFetch; }
});
