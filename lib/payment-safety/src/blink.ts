import { randomUUID } from "node:crypto";
import { blinkQuery, guardedMovement, positiveSats, ProviderError, type Store } from "./provider.ts";
import { finishDeposit } from "./settlement.ts";

export interface BlinkConfig {
  blinkApiKey?: string; blinkApiUrl: string; blinkWalletId?: string; mockBlink: boolean;
}
export interface Invoice {
  paymentRequest: string; paymentHash: string; amountSats: number; expiresAt: string; mock?: boolean;
}
export function createBlinkClient(config: BlinkConfig, store: Store) {
  async function walletId(): Promise<string> {
    if (config.blinkWalletId) return config.blinkWalletId;
    const data = await blinkQuery(config, `query { me { defaultAccount { wallets { id walletCurrency } } } }`);
    const wallet = data.me?.defaultAccount?.wallets?.find((w: any) => w.walletCurrency === "BTC");
    if (!wallet?.id) throw new ProviderError("Blink", "rejected", "BTC wallet unavailable");
    return wallet.id;
  }
  async function getLightningInvoiceStatus(paymentRequest: string): Promise<"PENDING" | "PAID" | "EXPIRED"> {
    if (config.mockBlink) return "PENDING";
    const data = await blinkQuery(config, `query InvoiceStatus($input: LnInvoicePaymentStatusByPaymentRequestInput!) {
      lnInvoicePaymentStatusByPaymentRequest(input:$input) { status paymentHash paymentRequest }
    }`, { input: { paymentRequest } });
    const result = data.lnInvoicePaymentStatusByPaymentRequest;
    if (!result || result.paymentRequest !== paymentRequest || !["PENDING", "PAID", "EXPIRED"].includes(result.status)) {
      throw new ProviderError("Blink", "unknown", "invalid invoice status");
    }
    return result.status;
  }
  async function send(
    transactionId: string, operation: string, input: Record<string, unknown>, amountSats: number,
  ): Promise<{ success: boolean; status: "SUCCESS" | "PENDING"; paymentHash?: string }> {
    positiveSats(amountSats);
    if (!transactionId) throw new ProviderError("Blink", "rejected", "A reserved transaction is required");
    return guardedMovement(store, transactionId, "external_send", async () => {
      if (config.mockBlink) return { success: true, status: "SUCCESS" as const, paymentHash: `mock_${randomUUID()}` };
      const types: Record<string, string> = {
        lnInvoicePaymentSend: "LnInvoicePaymentInput",
        lnAddressPaymentSend: "LnAddressPaymentSendInput",
        onChainPaymentSend: "OnChainPaymentSendInput",
      };
      const data = await blinkQuery(config, `mutation Send($input:${types[operation]}!) {
        ${operation}(input:$input) { status errors { code } transaction { id } }
      }`, { input: { ...input, walletId: await walletId() } }, true);
      const result = data[operation];
      if (result?.status === "FAILURE" || result?.status === "ALREADY_PAID") {
        throw new ProviderError("Blink", "rejected", "payment rejected; no new transfer confirmed");
      }
      if (!["SUCCESS", "PENDING"].includes(result?.status) || result?.errors?.length) {
        throw new ProviderError("Blink", "unknown", "payment outcome requires reconciliation");
      }
      return { success: true, status: result.status as "SUCCESS" | "PENDING", paymentHash: result.transaction?.id };
    });
  }
  return {
    walletId,
    async getBlinkBalance(): Promise<number> {
      if (config.mockBlink) throw new ProviderError("Blink", "rejected", "Live wallet unavailable in mock mode");
      const id = await walletId();
      const data = await blinkQuery(config, `query { me { defaultAccount { wallets { id walletCurrency balance } } } }`);
      const wallet = data.me?.defaultAccount?.wallets?.find((w: any) => w.id === id && w.walletCurrency === "BTC");
      if (!wallet || !Number.isSafeInteger(wallet.balance)) throw new ProviderError("Blink", "unknown", "wallet balance unavailable");
      return wallet.balance;
    },
    async createLightningInvoice(
      userId: string, amountSats: number, memo?: string, vaultId?: string, scheduledContributionId?: string,
    ): Promise<Invoice> {
      positiveSats(amountSats);
      if (vaultId) {
        const vault = await store.queryOne(`SELECT id FROM vaults WHERE id=$1 AND user_id=$2 AND status='active'`, [vaultId, userId]);
        if (!vault) throw new ProviderError("Deposit", "rejected", "Vault not available");
      }
      let invoice: { paymentRequest: string; paymentHash: string; satoshis: number };
      const requestedAt = Date.now();
      if (config.mockBlink) {
        const hash = `mock_${randomUUID()}`;
        invoice = { paymentRequest: `lnbc_mock_${hash}`, paymentHash: hash, satoshis: amountSats };
      } else {
        const data = await blinkQuery(config, `mutation CreateInvoice($input:LnInvoiceCreateInput!) {
          lnInvoiceCreate(input:$input) { invoice { paymentRequest paymentHash satoshis } errors { code } }
        }`, { input: { walletId: await walletId(), amount: amountSats, memo: memo ?? "UStack deposit", expiresIn: 60 } }, true);
        invoice = data.lnInvoiceCreate?.invoice;
        if (!invoice || data.lnInvoiceCreate?.errors?.length || invoice.satoshis !== amountSats
          || typeof invoice.paymentHash !== "string" || typeof invoice.paymentRequest !== "string") {
          throw new ProviderError("Blink", "unknown", "invoice creation unavailable");
        }
      }
      await store.execute(
        `INSERT INTO transactions(user_id,type,amount_sats,status,method,lightning_invoice,
          lightning_payment_hash,vault_id,scheduled_contribution_id)
         VALUES($1,'deposit',$2,'pending','lightning',$3,$4,$5,$6)`,
        [userId, amountSats, invoice.paymentRequest, invoice.paymentHash, vaultId ?? null, scheduledContributionId ?? null],
      );
      return {
        paymentRequest: invoice.paymentRequest, paymentHash: invoice.paymentHash, amountSats,
        expiresAt: new Date(requestedAt + 3_600_000).toISOString(), mock: config.mockBlink,
      };
    },
    getLightningInvoiceStatus,
    async reconcileInvoice(paymentHash: string, userId?: string): Promise<{ status: string; amountSats: number }> {
      const tx = await store.queryOne<{ id: string; status: string; amount_sats: string; lightning_invoice: string }>(
        `SELECT id,status,amount_sats,lightning_invoice FROM transactions
         WHERE lightning_payment_hash=$1 AND type='deposit' AND method='lightning'
         AND ($2::uuid IS NULL OR user_id=$2::uuid)`, [paymentHash, userId ?? null],
      );
      if (!tx) throw new ProviderError("Blink", "rejected", "Invoice not found");
      if (!["pending", "processing"].includes(tx.status)) return { status: tx.status, amountSats: Number(tx.amount_sats) };
      const status = await getLightningInvoiceStatus(tx.lightning_invoice);
      if (status === "PENDING") return { status: "pending", amountSats: Number(tx.amount_sats) };
      return finishDeposit(store, tx.id, status === "PAID" ? "confirmed" : "failed");
    },
    payLightningInvoice: (_userId: string, paymentRequest: string, amountSats: number, transactionId?: string) =>
      send(transactionId ?? "", "lnInvoicePaymentSend", { paymentRequest }, amountSats),
    payLightningAddress: (_userId: string, lnAddress: string, amountSats: number, transactionId?: string) =>
      send(transactionId ?? "", "lnAddressPaymentSend", { lnAddress, amount: amountSats, memo: "UStack withdrawal" }, amountSats),
    payOnChain: (_userId: string, address: string, amountSats: number, transactionId?: string) =>
      send(transactionId ?? "", "onChainPaymentSend", { address, amount: amountSats }, amountSats),
    async getOnChainFee(address: string, amountSats: number): Promise<number> {
      positiveSats(amountSats);
      if (config.mockBlink) return 500;
      const data = await blinkQuery(config, `query Fee($walletId:WalletId!,$address:OnChainAddress!,$amount:SatAmount!) {
        onChainTxFee(walletId:$walletId,address:$address,amount:$amount) { amount }
      }`, { walletId: await walletId(), address, amount: amountSats });
      const fee = data.onChainTxFee?.amount;
      if (!Number.isSafeInteger(fee) || fee < 0) throw new ProviderError("Blink", "unknown", "Fee estimate unavailable");
      return fee;
    },
    async confirmMockPayment(paymentHash: string, userId?: string): Promise<void> {
      if (!config.mockBlink || !userId) throw new ProviderError("Blink", "rejected", "Mock confirmation unavailable");
      const tx = await store.queryOne<{ id: string }>(
        `SELECT id FROM transactions WHERE lightning_payment_hash=$1 AND user_id=$2 AND type='deposit' AND method='lightning'`,
        [paymentHash, userId],
      );
      if (!tx || !paymentHash.startsWith("mock_")) throw new Error("Mock invoice not found");
      await finishDeposit(store, tx.id, "confirmed");
    },
  };
}
