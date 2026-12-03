import { createBlinkClient, type BlinkConfig } from "./blink.ts";
import { reconcileMobilePayment } from "./mobile.ts";
import { finishWithdrawal } from "./settlement.ts";
import { verifyProviderSignature, type Store } from "./provider.ts";

export function createPaymentWebhooks(
  store: Store,
  config: BlinkConfig & { blinkWebhookSecret?: string; lipilaWebhookSecret?: string; lipilaApiKey?: string; lipilaBaseUrl?: string },
  reverse: (amount: number, reason: string, transactionId: string) => Promise<string>,
) {
  return {
    async handleBlinkWebhook(request: Request): Promise<Response> {
      const raw = await request.text();
      if (!verifyProviderSignature(raw, request.headers, config.blinkWebhookSecret, "blink")) {
        return Response.json({ error: "Invalid or expired webhook signature" }, { status: 401 });
      }
      let body: any;
      try { body = JSON.parse(raw); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
      const tx = body?.transaction;
      if (body?.eventType === "receive.lightning") {
        const hash = tx?.initiationVia?.paymentHash;
        if (typeof hash !== "string" || tx?.status !== "success" || tx?.settlementCurrency !== "BTC"
          || !Number.isSafeInteger(tx?.settlementAmount) || tx.settlementAmount <= 0) {
          return Response.json({ error: "Invalid BTC settlement evidence" }, { status: 400 });
        }
        const local = await store.queryOne<{ amount_sats: string }>(
          `SELECT amount_sats FROM transactions WHERE lightning_payment_hash=$1 AND type='deposit' AND method='lightning'`, [hash],
        );
        if (!local) return Response.json({ ok: true, note: "No matching UStack deposit" });
        if (Number(local.amount_sats) !== tx.settlementAmount) return Response.json({ error: "Settlement amount mismatch" }, { status: 409 });
        // Signed payload is a wake-up hint. Re-read Blink's authenticated invoice
        // status before any internal balance changes.
        try {
          const result = await createBlinkClient(config, store).reconcileInvoice(hash);
          return Response.json({ ok: true, status: result.status });
        } catch { return Response.json({ error: "Settlement verification unavailable; retry" }, { status: 503 }); }
      }
      if (body?.eventType === "send.lightning" || body?.eventType === "send.onchain") {
        if (typeof tx?.id !== "string" || tx?.settlementCurrency !== "BTC"
          || !["success", "failure"].includes(tx?.status)) return Response.json({ ok: true, note: "Not a terminal BTC payment" });
        const local = await store.queryOne<{ id: string; amount_sats: string }>(
          `SELECT id,amount_sats FROM transactions WHERE metadata->>'providerTransactionId'=$1
           AND type='withdraw' AND method IN ('lightning','onchain')`, [tx.id],
        );
        if (!local) return Response.json({ ok: true, note: "No matching UStack withdrawal" });
        if (!Number.isSafeInteger(tx.settlementAmount)
          || Math.abs(tx.settlementAmount) !== Number(local.amount_sats)) {
          return Response.json({ error: "Settlement amount mismatch" }, { status: 409 });
        }
        await finishWithdrawal(store, local.id, tx.status === "success" ? "confirmed" : "failed");
      }
      return Response.json({ ok: true });
    },
    async handleLipilaWebhook(request: Request): Promise<Response> {
      const raw = await request.text();
      if (!verifyProviderSignature(raw, request.headers, config.lipilaWebhookSecret, "lipila")) {
        return Response.json({ error: "Invalid or expired webhook signature" }, { status: 401 });
      }
      let body: any;
      try { body = JSON.parse(raw); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
      // Both direct documented callbacks and the security guide's event envelope
      // are accepted, but identifiers are never substituted for each other.
      const data = body?.data ?? body;
      if (typeof data?.referenceId !== "string") return Response.json({ error: "Missing referenceId" }, { status: 400 });
      const local = await store.queryOne<{ id: string }>(
        `SELECT id FROM transactions WHERE method='mobile_money' AND type IN ('deposit','send')
         AND (external_id=$1 OR metadata->>'externalId'=$1)`, [data.referenceId],
      );
      if (!local) return Response.json({ ok: true, note: "No matching UStack payment" });
      try {
        const result = await reconcileMobilePayment(store, config, local.id, reverse);
        return Response.json({ ok: true, status: result.status });
      } catch { return Response.json({ error: "Settlement verification unavailable; retry" }, { status: 503 }); }
    },
  };
}
