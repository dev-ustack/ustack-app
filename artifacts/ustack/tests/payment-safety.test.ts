import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import {
  finishDeposit,
  finishWithdrawal,
  guardedMovement,
  invoiceSats,
  lipilaState,
  normalizeZambianPhone,
  validMarketSnapshot,
  validateLipilaEvidence,
  verifyProviderSignature,
  type Store,
} from "@workspace/payment-safety";

function serialStore(initial: Record<string, unknown>) {
  let state = structuredClone(initial);
  let tail = Promise.resolve();
  const writes: string[] = [];
  const db = {
    async queryOne<T>(sql: string): Promise<T | null> {
      if (sql.includes("FROM transactions") && sql.includes("type='deposit'")) {
        return structuredClone(state.transaction as T);
      }
      if (sql.includes("SELECT metadata FROM transactions")) {
        return { metadata: structuredClone(state.metadata ?? {}) } as T;
      }
      if (sql.includes("FROM transactions") && sql.includes("type IN ('withdraw','send')")) {
        return structuredClone(state.transaction as T);
      }
      if (sql.includes("FROM wallets")) return { user_id: "user-1" } as T;
      if (sql.includes("FROM vaults")) return { id: "vault-1" } as T;
      return null;
    },
    async query<T>(): Promise<T[]> { return []; },
    async execute(sql: string, params: unknown[] = []): Promise<void> {
      writes.push(sql);
      if (sql.includes("jsonb_build_object('providerOperations'")) {
        const key = String(params[1]);
        (state.metadata as Record<string, unknown> ??= {});
        const operations = (state.metadata as Record<string, any>).providerOperations ??= {};
        operations[key] = JSON.parse(String(params[2]));
      } else if (sql.includes("jsonb_set(metadata")) {
        const key = String(params[1]);
        const operations = (state.metadata as Record<string, any>).providerOperations ??= {};
        operations[key] = JSON.parse(String(params[2]));
      } else if (sql.includes("UPDATE wallets") && sql.includes("available_sats=available_sats+$1")) {
        state.credited = Number(state.credited ?? 0) + Number(params[0]);
      } else if (sql.includes("UPDATE wallets") && sql.includes("available_sats=available_sats-$1")) {
        state.refunded = Number(state.refunded ?? 0) + Number(params[0]);
      } else if (sql.includes("UPDATE transactions SET status=$2")) {
        (state.transaction as Record<string, unknown>).status = params[1];
      } else if (sql.includes("INSERT INTO notifications")) {
        state.notifications = Number(state.notifications ?? 0) + 1;
      } else if (sql.includes("INSERT INTO activity_logs")) {
        state.activities = Number(state.activities ?? 0) + 1;
      }
    },
  };
  const store: Store = {
    ...db,
    async withTransaction<T>(fn: (tx: typeof db) => Promise<T>): Promise<T> {
      let release!: () => void;
      const previous = tail;
      tail = new Promise<void>(resolve => { release = resolve; });
      await previous;
      try { return await fn(db); } finally { release(); }
    },
  };
  return { store, state, writes };
}

test("BOLT11 amount parser rejects amountless invoices and binds whole sats", () => {
  assert.equal(invoiceSats("lnbc10u1example"), 1_000);
  assert.throws(() => invoiceSats("lnbc1example"), /amount-bearing/);
  assert.throws(() => invoiceSats("lnbc1p1example"), /whole-sat/);
});

test("Lipila evidence requires exact reference, value, phone and ZMW currency", () => {
  assert.equal(normalizeZambianPhone("0977 123 456"), "260977123456");
  assert.equal(lipilaState("Successful"), "SUCCESS");
  const evidence = {
    referenceId: "ustack-reference", transactionId: "provider-id", status: "SUCCESS" as const,
    amount: 10, currency: "ZMW", phoneNumber: "260977123456", type: "Collection",
  };
  const expected = { referenceId: "ustack-reference", amountZmw: 10, phone: "0977123456", type: "Collection" as const };
  assert.doesNotThrow(() => validateLipilaEvidence(evidence, expected));
  assert.throws(() => validateLipilaEvidence({ ...evidence, referenceId: "other" }, expected));
  assert.throws(() => validateLipilaEvidence({ ...evidence, amount: 9.99 }, expected));
  assert.throws(() => validateLipilaEvidence({ ...evidence, currency: "USD" }, expected));
});

test("webhook signatures reject tampering and timestamps outside the replay window", () => {
  const key = randomBytes(32);
  const encoded = key.toString("base64");
  const raw = '{"eventType":"receive.lightning"}';
  const id = "event-1";
  const now = 1_800_000_000_000;
  const timestamp = String(now / 1000);
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${raw}`).digest("base64");
  const headers = new Headers({
    "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}`,
  });
  assert.equal(verifyProviderSignature(raw, headers, `whsec_${encoded}`, "blink", now), true);
  assert.equal(verifyProviderSignature(`${raw} `, headers, `whsec_${encoded}`, "blink", now), false);
  assert.equal(verifyProviderSignature(raw, headers, `whsec_${encoded}`, "blink", now + 301_000), false);
});

test("stale and inconsistent market snapshots cannot trigger PriceShield", () => {
  const now = Date.now();
  const current = new Date(now).toISOString();
  const previous = new Date(now - 86_400_000).toISOString();
  const snapshot = {
    priceUsd: 95, priceZmw: 2_600, referencePriceUsd: 100,
    change24hPct: -5, observedAt: current, referenceAt: previous,
  };
  assert.equal(validMarketSnapshot(snapshot, now), true);
  assert.equal(validMarketSnapshot({ ...snapshot, change24hPct: -7 }, now), false);
  assert.equal(validMarketSnapshot({ ...snapshot, observedAt: new Date(now - 180_000).toISOString() }, now), false);
  assert.equal(validMarketSnapshot({ ...snapshot, observedAt: new Date(now + 60_000).toISOString() }, now), false);
});

test("concurrent deposit confirmations credit once and create one outcome notice", async () => {
  const { store, state } = serialStore({
    transaction: {
      id: "deposit-1", user_id: "user-1", amount_sats: "500", status: "pending",
      vault_id: null, scheduled_contribution_id: null, method: "lightning",
    },
  });
  await Promise.all([
    finishDeposit(store, "deposit-1", "confirmed"),
    finishDeposit(store, "deposit-1", "confirmed"),
  ]);
  assert.equal(state.credited, 500);
  assert.equal(state.notifications, 1);
  assert.equal(state.activities, 1);
  assert.equal((state.transaction as any).status, "confirmed");
});

test("provider send barrier blocks duplicate external sends after an uncertain attempt", async () => {
  const { store, state } = serialStore({ metadata: {} });
  let sends = 0;
  const first = await guardedMovement(store, "withdraw-1", "lightning_send", async () => {
    sends++;
    return { paymentHash: "p-hash" };
  });
  const replay = await guardedMovement(store, "withdraw-1", "lightning_send", async () => {
    sends++;
    return { paymentHash: "duplicate" };
  });
  assert.deepEqual(replay, first);
  assert.equal(sends, 1);
  assert.equal((state.metadata as any).providerOperations.lightning_send.status, "confirmed");
});

test("confirmed failed withdrawal refunds the reserved balance once", async () => {
  const { store, state } = serialStore({
    transaction: {
      id: "withdraw-1", user_id: "user-1", amount_sats: "250", status: "pending", method: "lightning",
    },
  });
  await Promise.all([
    finishWithdrawal(store, "withdraw-1", "failed"),
    finishWithdrawal(store, "withdraw-1", "failed"),
  ]);
  assert.equal(state.credited, 250);
  assert.equal(state.notifications, 1);
  assert.equal(state.activities, 1);
  assert.equal((state.transaction as any).status, "failed");
});
