import { createPaymentWebhooks } from "@workspace/payment-safety";
import * as store from "../db/index.server.ts";
import { getServerConfig } from "../config.server.ts";
import { transferReserveToMain } from "./reserve.server.ts";
export const handleBlinkWebhook = (request: Request) =>
  createPaymentWebhooks(store, getServerConfig(), transferReserveToMain).handleBlinkWebhook(request);
export const handleLipilaWebhook = (request: Request) =>
  createPaymentWebhooks(store, getServerConfig(), transferReserveToMain).handleLipilaWebhook(request);
