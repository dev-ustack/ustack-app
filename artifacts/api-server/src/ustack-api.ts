import { Router } from "express";
import { Readable } from "node:stream";
import { handleMobileApi } from "./legacy/api/mobile-rest.server";
import { handleTreasuryApi } from "./legacy/api/treasury-api.server";
import { handleBlinkWebhook, handleLipilaWebhook } from "./legacy/api/webhook-handlers.server";
import { startPriceLoop } from "./legacy/api/price-loop.server";
import { startMobileMoneyReconciliation } from "./legacy/api/mobile-money-reconciliation.server";
import { startStackReminderScheduler } from "./legacy/api/stack-contributions.server";
import { recoverStuckWithdrawals } from "./legacy/api/recovery.server";
import { logger } from "./lib/logger";

export function startUstackJobs() {
  startPriceLoop();
  startMobileMoneyReconciliation();
  startStackReminderScheduler();
  void recoverStuckWithdrawals().catch(err => logger.error({ err }, "Withdrawal recovery failed"));
  setInterval(() => void recoverStuckWithdrawals().catch(() => logger.error("Withdrawal recovery unavailable")), 60_000);
}

// Keep the original Fetch API handlers, including raw webhook body verification.
// This must be mounted before Express's JSON body parser.
export const ustackApi = Router();
ustackApi.use(async (req, res, next) => {
  const pathname = new URL(req.originalUrl, "http://localhost").pathname;
  const mobile = pathname.startsWith("/api/mobile");
  const treasury = pathname.startsWith("/api/treasury-");
  const blink = pathname === "/api/blink-webhook" || pathname === "/webhooks/blink";
  const lipila = pathname === "/api/lipila-webhook" || pathname === "/api/webhooks/lipila"
    || pathname === "/webhooks/lipila";
  if (!mobile && !treasury && !blink && !lipila) return next();

  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) value.forEach(part => headers.append(key, part));
      else if (value !== undefined) headers.set(key, value);
    }
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const request = new Request(`${req.protocol}://${req.get("host")}${req.originalUrl}`, {
      method: req.method,
      headers,
      ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream, duplex: "half" } : {}),
    } as RequestInit);
    const response = mobile
      ? await handleMobileApi(request, pathname)
      : treasury
        ? await handleTreasuryApi(request, pathname)
        : req.method === "GET"
          ? Response.json({ ok: true, service: `UStack ${blink ? "Blink" : "Lipila"} webhook` })
          : await (blink ? handleBlinkWebhook(request) : handleLipilaWebhook(request));
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) Readable.fromWeb(response.body as never).pipe(res);
    else res.end();
  } catch (err) {
    next(err);
  }
});
