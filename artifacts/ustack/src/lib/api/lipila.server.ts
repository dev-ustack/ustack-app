import { createLipilaClient } from "@workspace/payment-safety";
import type { LipilaPaymentRequest } from "@workspace/payment-safety";
import { getServerConfig } from "../config.server.ts";

export type { LipilaPaymentRequest, LipilaTransactionResult, LipilaStatusResult } from "@workspace/payment-safety";
export const requestPayment = (request: LipilaPaymentRequest) => createLipilaClient(getServerConfig()).requestPayment(request);
export const disburseFunds = (request: LipilaPaymentRequest) => createLipilaClient(getServerConfig()).disburseFunds(request);
export const getLipilaStatus = (reference: string, type: "collections" | "disbursements" = "collections") =>
  createLipilaClient(getServerConfig()).getLipilaStatus(reference, type);
