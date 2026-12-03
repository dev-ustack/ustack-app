import { createHash } from "node:crypto";
import { createBlinkClient, type BlinkConfig } from "./blink.ts";
import { createLipilaClient, normalizeZambianPhone } from "./lipila.ts";
import { reconcileMobilePayment } from "./mobile.ts";
import { createReserveClient } from "./reserve.ts";
import { finishDeposit, finishWithdrawal } from "./settlement.ts";
import { definitelyRejected, guardedMovement, positiveSats, ProviderError, requireFreshRates, type Store } from "./provider.ts";

export interface PaymentConfig extends BlinkConfig {
  lipilaApiKey?: string; lipilaBaseUrl?: string; mockLipila: boolean;
  reserveBlinkApiKey?: string; reserveBlinkWalletId?: string; mockReserveBlink: boolean;
}
type PaymentInput = { userId: string; amountSats: number; requestId: string };

/** This checks the amount bound into BOLT11 before reserving a user balance. */
export function invoiceSats(invoice: string): number {
  const match = /^lnbc(\d+)([munp]?)1/i.exec(invoice);
  if (!match) throw new ProviderError("Lightning", "rejected", "Use an amount-bearing Bitcoin Lightning invoice or Lightning address");
  const factors: Record<string, number> = { "": 100_000_000, m: 100_000, u: 100, n: 0.1, p: 0.0001 };
  const sats = Number(match[1]) * factors[match[2].toLowerCase()]!;
  if (!Number.isSafeInteger(sats) || sats <= 0) throw new ProviderError("Lightning", "rejected", "Invoice must specify a whole-sat amount");
  return sats;
}

export function createPaymentActions(
  config: PaymentConfig, store: Store,
  prepareWithdrawal: (user: string, amount: number) => Promise<{ treasuryMode: "btc" | "usd" }>,
  validateContribution: (id: string, user: string, vault: string) => Promise<unknown>,
) {
  const blink = createBlinkClient(config, store);
  const reserve = createReserveClient(config, store);
  async function reserveTransaction(
    input: PaymentInput, method: string, type: "withdraw" | "send" | "deposit", details: Record<string, any>,
  ): Promise<{ id: string; status: string; existing: boolean }> {
    positiveSats(input.amountSats);
    if (!/^[0-9a-f-]{36}$/i.test(input.requestId)) throw new ProviderError("Payment", "rejected", "A unique payment request ID is required");
    const reference = `ustack-${input.userId}-${input.requestId}`;
    const { amountZmw: _quote, ...clientDetails } = details;
    const fingerprint = createHash("sha256").update(JSON.stringify({ method, type, amount: input.amountSats, ...clientDetails })).digest("hex");
    return store.withTransaction(async db => {
      await db.execute(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, [reference]);
      const existing = await db.queryOne<{ id: string; status: string; metadata: Record<string, any> }>(
        `SELECT id,status,metadata FROM transactions WHERE external_id=$1 AND user_id=$2 FOR UPDATE`, [reference, input.userId],
      );
      if (existing) {
        if (existing.metadata?.fingerprint !== fingerprint) throw new ProviderError("Payment", "rejected", "Request ID already used for different payment details");
        return { id: existing.id, status: existing.status, existing: true };
      }
      if (type !== "deposit") {
        const wallet = await db.queryOne<{ available_sats: string }>(
          `SELECT available_sats FROM wallets WHERE user_id=$1 FOR UPDATE`, [input.userId],
        );
        if (!wallet || Number(wallet.available_sats) < input.amountSats) throw new ProviderError("Payment", "rejected", "Insufficient balance");
        await db.execute(`UPDATE wallets SET available_sats=available_sats-$1,updated_at=NOW() WHERE user_id=$2`, [input.amountSats, input.userId]);
      }
      const tx = await db.queryOne<{ id: string }>(
        `INSERT INTO transactions(user_id,type,amount_sats,status,method,external_id,metadata,vault_id,scheduled_contribution_id,lightning_invoice)
         VALUES($1,$2,$3,'pending',$4,$5,$6::jsonb,$7,$8,$9) RETURNING id`,
        [input.userId, type, input.amountSats, method, reference,
          JSON.stringify({ ...details, fingerprint, externalId: reference }), details.vaultId ?? null,
          details.scheduledContributionId ?? null, method === "lightning" ? details.destination : null],
      );
      if (!tx) throw new Error("Payment reservation unavailable");
      return { id: tx.id, status: "pending", existing: false };
    });
  }
  async function withdraw(input: PaymentInput & { method: "lightning" | "onchain" | "mobile_money"; destination: string }) {
    const isAddress = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.destination);
    if (input.method === "lightning" && !isAddress && invoiceSats(input.destination) !== input.amountSats) {
      throw new ProviderError("Lightning", "rejected", "Amount must match the Lightning invoice");
    }
    const phone = input.method === "mobile_money" ? normalizeZambianPhone(input.destination) : undefined;
    const rates = input.method === "mobile_money" ? await requireFreshRates(store) : null;
    const amountZmw = rates ? Math.round(input.amountSats / 100_000_000 * rates.priceZmw * 100) / 100 : undefined;
    if (amountZmw !== undefined && amountZmw <= 0) throw new ProviderError("Lipila", "rejected", "Amount is below one ngwee");
    const tx = await reserveTransaction(input, input.method, input.method === "mobile_money" ? "send" : "withdraw",
      { destination: input.destination, ...(phone ? { phone, amountZmw } : {}) });
    if (tx.existing) {
      if (tx.status === "failed") throw new ProviderError("Payment", "rejected", "This payment failed; start a new payment to try again");
      return { success: true, ok: true, status: tx.status === "confirmed" ? "SUCCESS" as const : "PENDING" as const,
        pending: tx.status !== "confirmed", transactionId: tx.id, treasuryMode: "btc" as const };
    }
    let treasuryMode: "btc" | "usd" = "btc";
    let reserveSucceeded = false;
    try {
      if (input.method === "mobile_money") {
        await reserve.transferMainToReserve(input.amountSats, "User-confirmed mobile-money payout", tx.id, rates!.priceZmw, rates!.priceUsd);
        reserveSucceeded = true;
        const row = await store.queryOne<{ external_id: string }>(`SELECT external_id FROM transactions WHERE id=$1`, [tx.id]);
        const result = await guardedMovement(store, tx.id, "lipila_send", () =>
          createLipilaClient(config).disburseFunds({ phone: phone!, amountZmw: amountZmw!, externalId: row!.external_id }));
        await store.execute(`UPDATE transactions SET metadata=metadata || $2::jsonb,updated_at=NOW() WHERE id=$1`,
          [tx.id, JSON.stringify({ lipilaTransactionId: result.transactionId })]);
        // The authenticated status endpoint, not request acceptance, finalizes a payout.
        return { success: true, ok: true, status: "PENDING" as const, pending: true, transactionId: tx.id, treasuryMode };
      }
      treasuryMode = (await prepareWithdrawal(input.userId, input.amountSats)).treasuryMode;
      const result = input.method === "onchain"
        ? await blink.payOnChain(input.userId, input.destination, input.amountSats, tx.id)
        : isAddress
          ? await blink.payLightningAddress(input.userId, input.destination, input.amountSats, tx.id)
          : await blink.payLightningInvoice(input.userId, input.destination, input.amountSats, tx.id);
      if (result.paymentHash) {
        await store.execute(`UPDATE transactions SET metadata=metadata || $2::jsonb,updated_at=NOW() WHERE id=$1`,
          [tx.id, JSON.stringify({ providerTransactionId: result.paymentHash, treasuryMode })]);
      }
      if (result.status === "SUCCESS") await finishWithdrawal(store, tx.id, "confirmed");
      return { ...result, ok: true, pending: result.status === "PENDING", transactionId: tx.id, treasuryMode };
    } catch (error) {
      if (definitelyRejected(error)) {
        if (reserveSucceeded) {
          // A confirmed rejected Lipila request can be compensated; an unknown
          // request outcome cannot. Reversal failure intentionally keeps funds held.
          await reserve.transferReserveToMain(input.amountSats, "Reversal of rejected payout request", tx.id);
        }
        await finishWithdrawal(store, tx.id, "failed");
        throw error;
      }
      await store.execute(
        `UPDATE transactions SET metadata=COALESCE(metadata,'{}'::jsonb) || '{"requiresReconciliation":true}'::jsonb,
         updated_at=NOW() WHERE id=$1`, [tx.id],
      );
      return { success: true, ok: true, status: "PENDING" as const, pending: true,
        transactionId: tx.id, treasuryMode, message: "Payment outcome is being checked. Do not send it again." };
    }
  }
  return {
    withdraw,
    async mobileDeposit(input: PaymentInput & { phone: string; provider: string; vaultId?: string; scheduledContributionId?: string }) {
      const phone = normalizeZambianPhone(input.phone);
      if (input.vaultId) {
        const vault = await store.queryOne(`SELECT id FROM vaults WHERE id=$1 AND user_id=$2 AND status='active'`, [input.vaultId, input.userId]);
        if (!vault) throw new ProviderError("Deposit", "rejected", "Vault not available");
      }
      if (input.scheduledContributionId) {
        if (!input.vaultId) throw new Error("Stack Vault required");
        await validateContribution(input.scheduledContributionId, input.userId, input.vaultId);
      }
      const rates = await requireFreshRates(store);
      const amountZmw = Math.round(input.amountSats / 100_000_000 * rates.priceZmw * 100) / 100;
      if (amountZmw <= 0) throw new ProviderError("Lipila", "rejected", "Amount is below one ngwee");
      const tx = await reserveTransaction(input, "mobile_money", "deposit", {
        phone, amountZmw, provider: input.provider, vaultId: input.vaultId, scheduledContributionId: input.scheduledContributionId,
      });
      if (!tx.existing) {
        const row = await store.queryOne<{ external_id: string }>(`SELECT external_id FROM transactions WHERE id=$1`, [tx.id]);
        try {
          const result = await guardedMovement(store, tx.id, "lipila_collection", () =>
            createLipilaClient(config).requestPayment({ phone, amountZmw, externalId: row!.external_id }));
          await store.execute(`UPDATE transactions SET metadata=metadata || $2::jsonb,updated_at=NOW() WHERE id=$1`,
            [tx.id, JSON.stringify({ lipilaTransactionId: result.transactionId })]);
          if (result.status === "FAILED") await finishDeposit(store, tx.id, "failed");
        } catch (error) {
          if (definitelyRejected(error)) {
            await finishDeposit(store, tx.id, "failed");
            throw error;
          }
          // Reference was saved before the request. The worker can find an accepted
          // collection after a timeout without issuing another handset prompt.
        }
      }
      const current = await store.queryOne<{ status: string }>(`SELECT status FROM transactions WHERE id=$1`, [tx.id]);
      return { ok: true, pending: current?.status !== "confirmed" && current?.status !== "failed", mock: false,
        amountSats: input.amountSats, amountZmw, transactionId: tx.id, txId: tx.id,
        status: current?.status ?? "pending", message: "Check your phone and payment status for confirmation." };
    },
    async checkMobile(userId: string, identifier: string) {
      const tx = await store.queryOne<{ id: string }>(
        `SELECT id FROM transactions WHERE user_id=$1 AND method='mobile_money'
         AND (id::text=$2 OR metadata->>'lipilaTransactionId'=$2 OR external_id=$2)`,
        [userId, identifier],
      );
      if (!tx) throw new ProviderError("Payment", "rejected", "Payment not found");
      const result = await reconcileMobilePayment(store, config, tx.id, reserve.transferReserveToMain);
      return { status: result.status === "confirmed" ? "SUCCESS" as const : result.status === "failed" ? "FAILED" as const : "PENDING" as const };
    },
  };
}
