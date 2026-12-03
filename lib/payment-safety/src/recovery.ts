import { createBlinkClient, type BlinkConfig } from "./blink.ts";
import { blinkQuery, ProviderError, type Store } from "./provider.ts";
import { finishWithdrawal } from "./settlement.ts";

export async function reconcileBlinkWithdrawal(store: Store, config: BlinkConfig, id: string): Promise<void> {
  const row = await store.queryOne<{ status: string; amount_sats: string; method: string; metadata: Record<string, any> | null; lightning_invoice: string | null }>(
    `SELECT status,amount_sats,method,metadata,lightning_invoice FROM transactions
     WHERE id=$1 AND type='withdraw' AND method IN ('lightning','onchain')`, [id],
  );
  if (!row || !["initiated", "pending", "processing"].includes(row.status)) return;
  const providerId = row.metadata?.providerTransactionId
    ?? row.metadata?.providerOperations?.external_send?.result?.paymentHash;
  const invoice = row.lightning_invoice;
  const byInvoice = !providerId && row.method === "lightning" && /^lnbc/i.test(invoice ?? "");
  if (!providerId && !byInvoice) throw new ProviderError("Blink", "unknown", "Payment requires manual provider reconciliation");
  const wallet = await createBlinkClient(config, store).walletId();
  const fields = "id direction settlementAmount settlementCurrency status";
  const data = await blinkQuery(config, byInvoice
    ? `query Recover($request:LnPaymentRequest!) {
        me { defaultAccount { wallets { id ... on BTCWallet { transactionsByPaymentRequest(paymentRequest:$request) { ${fields} } } } } }
      }`
    : `query Recover($id:ID!) {
        me { defaultAccount { wallets { id ... on BTCWallet { transactionById(transactionId:$id) { ${fields} } } } } }
      }`, byInvoice ? { request: invoice } : { id: providerId });
  const found = data.me?.defaultAccount?.wallets?.find((w: any) => w.id === wallet);
  const rows: any[] = byInvoice ? found?.transactionsByPaymentRequest ?? [] : found?.transactionById ? [found.transactionById] : [];
  const tx = rows.find(t => {
    const settlementAmount = Number(t.settlementAmount);
    return t.direction === "SEND" && t.settlementCurrency === "BTC"
      && Number.isSafeInteger(settlementAmount) && Math.abs(settlementAmount) === Number(row.amount_sats)
      && (!providerId || t.id === providerId);
  });
  if (!tx || !["SUCCESS", "FAILURE", "PENDING"].includes(tx.status)) throw new ProviderError("Blink", "unknown", "Payment confirmation unavailable");
  if (tx.status !== "PENDING") await finishWithdrawal(store, id, tx.status === "SUCCESS" ? "confirmed" : "failed");
}
