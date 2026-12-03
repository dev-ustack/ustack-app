import { createLipilaClient, validateLipilaEvidence } from "./lipila.ts";
import { positiveSats, ProviderError, type Store } from "./provider.ts";
import { finishDeposit, finishWithdrawal, type DepositRow } from "./settlement.ts";

export async function reconcileMobilePayment(
  store: Store, config: { lipilaApiKey?: string; lipilaBaseUrl?: string }, id: string,
  transferReserveToMain: (amount: number, reason: string, transactionId: string) => Promise<string>,
): Promise<{ status: string; amountSats: number }> {
  const row = await store.queryOne<DepositRow & { type: string; external_id: string | null }>(
    `SELECT id,user_id,amount_sats,status,type,method,vault_id,scheduled_contribution_id,metadata,external_id
     FROM transactions WHERE id=$1 AND method='mobile_money'`, [id],
  );
  if (!row || !["deposit", "send"].includes(row.type)) throw new ProviderError("Lipila", "rejected", "transaction not found");
  const amountSats = Number(row.amount_sats);
  positiveSats(amountSats);
  if (!["pending", "processing", "initiated"].includes(row.status)) return { status: row.status, amountSats };
  const meta = row.metadata ?? {};
  const referenceId = meta.externalId ?? row.external_id;
  if (!referenceId || !Number.isFinite(meta.amountZmw) || !meta.phone) {
    throw new ProviderError("Lipila", "unknown", "original payment details require reconciliation");
  }
  const result = await createLipilaClient(config).getLipilaStatus(referenceId, row.type === "deposit" ? "collections" : "disbursements");
  validateLipilaEvidence(result, {
    referenceId, amountZmw: meta.amountZmw, phone: meta.phone,
    type: row.type === "deposit" ? "Collection" : "Disbursement",
  });
  if (meta.lipilaTransactionId && result.transactionId !== meta.lipilaTransactionId) {
    throw new ProviderError("Lipila", "unknown", "provider identifier mismatch");
  }
  if (result.status === "PENDING") return { status: "pending", amountSats };
  if (row.type === "deposit") {
    if (result.status === "SUCCESS") {
      await transferReserveToMain(amountSats, "Confirmed mobile-money deposit", row.id);
    }
    return finishDeposit(store, row.id, result.status === "SUCCESS" ? "confirmed" : "failed");
  }
  if (result.status === "FAILED") {
    // Reversal is itself a guarded operation. A crash or unknown treasury outcome
    // must hold the reservation rather than create an unbacked automatic refund.
    const transfer = await store.queryOne<{ blink_tx_id: string }>(
      `SELECT blink_tx_id FROM wallet_transfers WHERE transaction_id=$1
       AND from_wallet='main' AND to_wallet='reserve' LIMIT 1`, [row.id],
    );
    if (!transfer) throw new ProviderError("Lipila", "unknown", "treasury movement requires reconciliation before refund");
    await transferReserveToMain(amountSats, "Reversal of rejected mobile-money payout", row.id);
  }
  await finishWithdrawal(store, row.id, result.status === "SUCCESS" ? "confirmed" : "failed");
  return { status: result.status === "SUCCESS" ? "confirmed" : "failed", amountSats };
}
