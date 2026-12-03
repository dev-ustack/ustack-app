import { randomUUID } from "node:crypto";
import { blinkQuery, guardedMovement, positiveSats, ProviderError, type Store } from "./provider.ts";

export function createReserveClient(config: {
  blinkApiKey?: string; blinkWalletId?: string; blinkApiUrl: string; mockBlink: boolean;
  reserveBlinkApiKey?: string; reserveBlinkWalletId?: string; mockReserveBlink: boolean;
}, store: Store) {
  async function getWallet(reserve: boolean): Promise<{ id: string; balance: number }> {
    const data = await blinkQuery({
      blinkApiUrl: config.blinkApiUrl, blinkApiKey: reserve ? config.reserveBlinkApiKey : config.blinkApiKey,
    }, `query { me { defaultAccount { wallets { id walletCurrency balance } } } }`);
    const wallet = data.me?.defaultAccount?.wallets?.find((w: any) => w.walletCurrency === "BTC");
    if (!wallet?.id || !Number.isSafeInteger(wallet.balance)) throw new ProviderError("Blink", "unknown", "treasury wallet unavailable");
    return wallet;
  }
  async function transfer(
    reserveToMain: boolean, amount: number, reason: string, transactionId?: string,
    rateZmw?: number | null, rateUsd?: number | null,
  ): Promise<string> {
    positiveSats(amount);
    if (!transactionId) throw new ProviderError("Blink", "rejected", "Durable transfer transaction required");
    const from = reserveToMain ? "reserve" : "main", to = reserveToMain ? "main" : "reserve";
    const existing = await store.queryOne<{ blink_tx_id: string }>(
      `SELECT blink_tx_id FROM wallet_transfers WHERE transaction_id=$1 AND from_wallet=$2 AND to_wallet=$3 LIMIT 1`,
      [transactionId, from, to],
    );
    if (existing) return existing.blink_tx_id;
    return guardedMovement(store, transactionId, `${from}_to_${to}`, async () => {
      let providerId: string;
      if (config.mockBlink && config.mockReserveBlink) {
        providerId = `mock_transfer_${randomUUID()}`;
      } else {
        if (!config.blinkApiKey || !config.reserveBlinkApiKey) throw new ProviderError("Blink", "rejected", "Treasury credentials unavailable");
        const [main, reserve] = await Promise.all([getWallet(false), getWallet(true)]);
        const data = await blinkQuery({
          blinkApiUrl: config.blinkApiUrl, blinkApiKey: reserveToMain ? config.reserveBlinkApiKey : config.blinkApiKey,
        }, `mutation Transfer($input:IntraLedgerPaymentSendInput!) {
          intraLedgerPaymentSend(input:$input) { status errors { code } transaction { id } }
        }`, { input: {
          walletId: reserveToMain ? reserve.id : main.id,
          recipientWalletId: reserveToMain ? main.id : reserve.id,
          amount, memo: `UStack ${transactionId}`,
        } }, true);
        const result = data.intraLedgerPaymentSend;
        if (result?.status === "FAILURE") throw new ProviderError("Blink", "rejected", "Treasury transfer rejected");
        if (result?.status !== "SUCCESS" || !result.transaction?.id || result.errors?.length) {
          throw new ProviderError("Blink", "unknown", "Treasury transfer requires reconciliation");
        }
        providerId = result.transaction.id;
      }
      // Log before releasing the durable barrier. A DB failure leaves the
      // barrier unknown and blocks another external transfer.
      await store.withTransaction(async db => {
        await db.execute(
          `INSERT INTO wallet_transfers(from_wallet,to_wallet,amount_sats,reason,blink_tx_id,transaction_id)
           VALUES($1,$2,$3,$4,$5,$6)`, [from, to, amount, reason, providerId, transactionId],
        );
        await db.execute(
          `INSERT INTO activity_logs(user_id,action,title,meta) VALUES(NULL,'wallet_transfer',$1,$2)`,
          [`${from} → ${to}`, JSON.stringify({ transactionId, providerId, amountSats: amount, exchangeRateZmw: rateZmw, exchangeRateUsd: rateUsd })],
        );
      });
      return providerId;
    });
  }
  return {
    getReserveBalance: async () => (await getWallet(true)).balance,
    getMainBalance: async () => (await getWallet(false)).balance,
    transferReserveToMain: (amount: number, reason: string, id?: string, zmw?: number | null, usd?: number | null) => transfer(true, amount, reason, id, zmw, usd),
    transferMainToReserve: (amount: number, reason: string, id?: string, zmw?: number | null, usd?: number | null) => transfer(false, amount, reason, id, zmw, usd),
  };
}
