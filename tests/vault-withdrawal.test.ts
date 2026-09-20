import assert from "node:assert/strict";
import { mock, test } from "node:test";

interface FakeVault {
  id: string;
  user_id: string;
  name: string;
  vault_type: "stack" | "hodl";
  current_sats: number;
  goal_sats: number;
  locked_until: string | null;
  created_at: string;
  commitment_months: number | null;
  withdrawal_penalty_pct: number | null;
}

interface FakeState {
  vault: FakeVault;
  wallet: { available_sats: number; vault_sats: number };
  transactions: Array<{ id: string; metadata: string; external_id: string | null; type: string }>;
  activityCount: number;
  failWithdrawalRecord: boolean;
}

let activeState: FakeState | null = null;
let nextTransactionId = 1;

function makeState(overrides: Partial<FakeState["vault"]> = {}): FakeState {
  const now = Date.now();
  return {
    vault: {
      id: "vault-1",
      user_id: "user-1",
      name: "Test Vault",
      vault_type: "hodl",
      current_sats: 1_000,
      goal_sats: 2_000,
      locked_until: new Date(now + 86_400_000).toISOString(),
      created_at: new Date(now - 86_400_000).toISOString(),
      commitment_months: 3,
      withdrawal_penalty_pct: 0,
      ...overrides,
    },
    wallet: { available_sats: 100, vault_sats: 1_000 },
    transactions: [],
    activityCount: 0,
    failWithdrawalRecord: false,
  };
}

function cloneState(state: FakeState): FakeState {
  return structuredClone(state);
}

function fakeDb(state: FakeState) {
  return {
    async queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      if (sql.includes("SELECT * FROM vaults")) {
        return (params[0] === state.vault.id && params[1] === state.vault.user_id
          ? state.vault
          : null) as T | null;
      }
      if (sql.includes("SELECT id, metadata FROM transactions")) {
        const existing = state.transactions.find((tx) =>
          tx.type === "vault_withdraw"
          && tx.external_id === params[0]
        );
        return (existing ?? null) as T | null;
      }
      if (sql.includes("SELECT vault_sats FROM wallets")) {
        return state.wallet as T;
      }
      if (sql.startsWith("INSERT INTO transactions")) {
        if (state.failWithdrawalRecord) return null;
        const row = {
          id: `transaction-${nextTransactionId++}`,
          metadata: String(params[3]),
          external_id: (params[4] as string | null) ?? null,
          type: "vault_withdraw",
        };
        state.transactions.push(row);
        return { id: row.id } as T;
      }
      throw new Error(`Unexpected queryOne: ${sql}`);
    },

    async execute(sql: string, params: unknown[] = []): Promise<void> {
      if (sql.startsWith("UPDATE vaults")) {
        state.vault.current_sats -= Number(params[0]);
        return;
      }
      if (sql.startsWith("UPDATE wallets")) {
        state.wallet.available_sats += Number(params[0]);
        state.wallet.vault_sats -= Number(params[1]);
        return;
      }
      if (sql.startsWith("INSERT INTO transactions")) {
        state.transactions.push({
          id: `penalty-${nextTransactionId++}`,
          metadata: String(params[3]),
          external_id: null,
          type: "vault_penalty",
        });
        return;
      }
      if (sql.startsWith("INSERT INTO activity_logs")) {
        state.activityCount++;
        return;
      }
      throw new Error(`Unexpected execute: ${sql}`);
    },
  };
}

mock.module("../src/lib/db/index.server.ts", {
  namedExports: {
    withTransaction: async <T>(callback: (db: ReturnType<typeof fakeDb>) => Promise<T>): Promise<T> => {
      if (!activeState) throw new Error("No fake withdrawal state configured");
      const snapshot = cloneState(activeState);
      try {
        return await callback(fakeDb(activeState));
      } catch (error) {
        Object.assign(activeState, snapshot);
        throw error;
      }
    },
  },
});

const { withdrawFromVaultAtomic } = await import("../src/lib/api/vault-withdrawal.server.ts");

test("HODL withdrawals apply the penalty only to the requested amount", async () => {
  activeState = makeState();
  const result = await withdrawFromVaultAtomic({
    userId: "user-1",
    vaultId: "vault-1",
    amountSats: 400,
    requestId: "partial-hodl-1",
  });

  assert.equal(result.status, "confirmed");
  assert.ok(result.penalty > 0);
  assert.equal(result.net + result.penalty, 400);
  assert.equal(activeState.vault.current_sats, 600);
  assert.equal(activeState.wallet.vault_sats, 600);
  assert.equal(activeState.wallet.available_sats, 100 + result.net);
  assert.equal(activeState.transactions.filter((tx) => tx.type === "vault_penalty").length, 1);
});

test("duplicate request IDs replay the original result without double spending", async () => {
  activeState = makeState();
  const input = {
    userId: "user-1",
    vaultId: "vault-1",
    amountSats: 250,
    requestId: "same-request",
  };

  const first = await withdrawFromVaultAtomic(input);
  const balanceAfterFirst = cloneState(activeState);
  const second = await withdrawFromVaultAtomic(input);

  assert.deepEqual(second, first);
  assert.deepEqual(activeState, balanceAfterFirst);
  assert.equal(activeState.transactions.filter((tx) => tx.type === "vault_withdraw").length, 1);
  assert.equal(activeState.transactions.filter((tx) => tx.type === "vault_penalty").length, 1);
});

test("over-withdrawals are rejected without changing balances", async () => {
  activeState = makeState();
  const before = cloneState(activeState);

  await assert.rejects(
    withdrawFromVaultAtomic({
      userId: "user-1",
      vaultId: "vault-1",
      amountSats: 1_001,
    }),
    /Insufficient vault balance/,
  );

  assert.deepEqual(activeState, before);
});

test("failed transaction recording rolls back balance and audit changes", async () => {
  activeState = makeState();
  activeState.failWithdrawalRecord = true;
  const before = cloneState(activeState);

  await assert.rejects(
    withdrawFromVaultAtomic({
      userId: "user-1",
      vaultId: "vault-1",
      amountSats: 200,
    }),
    /Unable to record vault withdrawal/,
  );

  assert.deepEqual(activeState, before);
});

test("Stack withdrawals retain the existing 45% early penalty and no HODL event", async () => {
  activeState = makeState({
    vault_type: "stack",
    locked_until: null,
    commitment_months: null,
    withdrawal_penalty_pct: 45,
    current_sats: 1_000,
    goal_sats: 2_000,
  });

  const result = await withdrawFromVaultAtomic({
    userId: "user-1",
    vaultId: "vault-1",
    amountSats: 200,
  });

  assert.equal(result.penalty, 90);
  assert.equal(result.net, 110);
  assert.equal(result.penaltyPct, 45);
  assert.equal(activeState.transactions.filter((tx) => tx.type === "vault_penalty").length, 0);
  assert.equal(activeState.vault.current_sats, 800);
  assert.equal(activeState.wallet.vault_sats, 800);
  assert.equal(activeState.wallet.available_sats, 210);
});