import { ProviderError, positiveSats, type Store } from "./provider.ts";

export interface DepositRow {
  id: string; user_id: string; amount_sats: string | number; status: string;
  vault_id: string | null; scheduled_contribution_id: string | null;
  method: string; metadata?: Record<string, any> | null;
}

/**
 * All deposit paths use the same row lock and transaction. A callback racing
 * foreground/background polling can commit exactly one balance credit and notice.
 * External settlement must be verified BEFORE calling this function.
 */
export async function finishDeposit(store: Store, transactionId: string, outcome: "confirmed" | "failed"): Promise<{ status: string; amountSats: number }> {
  return store.withTransaction(async db => {
    const tx = await db.queryOne<DepositRow>(
      `SELECT id,user_id,amount_sats,status,vault_id,scheduled_contribution_id,method,metadata
       FROM transactions WHERE id=$1 AND type='deposit' FOR UPDATE`, [transactionId],
    );
    if (!tx) throw new ProviderError("Deposit", "rejected", "transaction not found");
    const amount = Number(tx.amount_sats);
    positiveSats(amount);
    if (!["pending", "processing"].includes(tx.status)) return { status: tx.status, amountSats: amount };
    if (outcome === "confirmed") {
      // Lock/check ownership first. No aggregate can be credited if its destination disappeared.
      const wallet = await db.queryOne<{ user_id: string }>(
        `SELECT user_id FROM wallets WHERE user_id=$1 FOR UPDATE`, [tx.user_id],
      );
      if (!wallet) throw new Error("Deposit destination wallet unavailable");
      if (tx.vault_id) {
        const vault = await db.queryOne<{ id: string }>(
          `SELECT id FROM vaults WHERE id=$1 AND user_id=$2 AND status='active' FOR UPDATE`,
          [tx.vault_id, tx.user_id],
        );
        if (!vault) throw new Error("Deposit destination Vault unavailable");
        await db.execute(
          `UPDATE vaults SET current_sats=current_sats+$1,last_deposit_at=NOW(),
           streak_days=CASE WHEN last_deposit_at>NOW()-INTERVAL '48 hours' THEN streak_days+1 ELSE 1 END,
           updated_at=NOW() WHERE id=$2 AND user_id=$3`, [amount, tx.vault_id, tx.user_id],
        );
      }
      await db.execute(tx.vault_id
        ? `UPDATE wallets SET vault_sats=vault_sats+$1,updated_at=NOW() WHERE user_id=$2`
        : `UPDATE wallets SET available_sats=available_sats+$1,updated_at=NOW() WHERE user_id=$2`,
      [amount, tx.user_id]);
      await db.execute(
        `INSERT INTO activity_logs(user_id,action,title,meta) VALUES($1,$2,$3,$4)`,
        [tx.user_id, tx.vault_id ? "vault_deposit" : "deposit", `Added ${amount.toLocaleString()} sats`,
          JSON.stringify({ transactionId: tx.id, method: tx.method, vaultId: tx.vault_id })],
      );
    }
    await db.execute(`UPDATE transactions SET status=$2,updated_at=NOW() WHERE id=$1`, [tx.id, outcome]);
    if (tx.scheduled_contribution_id) {
      await db.execute(
        `UPDATE scheduled_contributions SET status=$2,
         actual_amount_sats=CASE WHEN $2='completed' THEN $3 ELSE actual_amount_sats END,updated_at=NOW()
         WHERE id=$1 AND status='pending'`,
        [tx.scheduled_contribution_id, outcome === "confirmed" ? "completed" : "failed", amount],
      );
    }
    await db.execute(
      `INSERT INTO notifications(user_id,kind,title,body,data) VALUES($1,$2,$3,$4,$5::jsonb)`,
      [tx.user_id, outcome === "confirmed" ? "deposit" : "failed",
        outcome === "confirmed" ? (tx.vault_id ? "Vault deposit confirmed" : "Deposit confirmed") : "Deposit failed",
        outcome === "confirmed"
          ? `Your ${tx.method === "lightning" ? "Lightning" : "Mobile Money"} deposit of ${amount.toLocaleString()} sats has arrived${tx.vault_id ? " in your Vault" : ""}.`
          : "Your deposit could not be completed. No sats were added.",
        JSON.stringify({ transactionId: tx.id, vaultId: tx.vault_id, type: "payment_outcome" })],
    );
    return { status: outcome, amountSats: amount };
  });
}

/** Resolves a debit already reserved in the same transaction row, once only. */
export async function finishWithdrawal(
  store: Store, transactionId: string, outcome: "confirmed" | "failed",
): Promise<void> {
  await store.withTransaction(async db => {
    const tx = await db.queryOne<{ id: string; user_id: string; amount_sats: string; status: string; method: string }>(
      `SELECT id,user_id,amount_sats,status,method FROM transactions
       WHERE id=$1 AND type IN ('withdraw','send') FOR UPDATE`, [transactionId],
    );
    if (!tx || !["initiated", "pending", "processing"].includes(tx.status)) return;
    const amount = Number(tx.amount_sats);
    positiveSats(amount);
    if (outcome === "failed") {
      await db.execute(
        `UPDATE wallets SET available_sats=available_sats+$1,updated_at=NOW() WHERE user_id=$2`,
        [amount, tx.user_id],
      );
    }
    await db.execute(`UPDATE transactions SET status=$2,updated_at=NOW() WHERE id=$1`, [tx.id, outcome]);
    await db.execute(
      `INSERT INTO activity_logs(user_id,action,title,meta) VALUES($1,$2,$3,$4)`,
      [tx.user_id, outcome === "confirmed" ? "withdraw" : "withdraw_failed",
        outcome === "confirmed" ? `Sent ${amount.toLocaleString()} sats` : `Refunded ${amount.toLocaleString()} sats`,
        JSON.stringify({ transactionId: tx.id, method: tx.method, outcome })],
    );
    await db.execute(
      `INSERT INTO notifications(user_id,kind,title,body,data) VALUES($1,$2,$3,$4,$5::jsonb)`,
      [tx.user_id, outcome === "confirmed" ? "withdraw" : "failed",
        outcome === "confirmed" ? "Payment confirmed" : "Payment failed",
        outcome === "confirmed" ? `Your ${amount.toLocaleString()} sats payment is confirmed.`
          : "Your payment failed. Your reserved sats have been returned.",
        JSON.stringify({ transactionId: tx.id, type: "payment_outcome" })],
    );
  });
}
