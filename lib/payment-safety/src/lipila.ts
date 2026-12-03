import { ProviderError, providerJson } from "./provider.ts";

export interface LipilaPaymentRequest {
  phone: string; amountZmw: number; externalId: string; narration?: string; fullName?: string; email?: string;
}
export interface LipilaTransactionResult {
  transactionId: string; externalId: string; status: "PENDING" | "SUCCESS" | "FAILED"; message: string;
}
export interface LipilaStatusResult {
  transactionId: string; referenceId: string; status: "PENDING" | "SUCCESS" | "FAILED";
  amount: number; currency: string; phoneNumber: string; type: string;
}
export function normalizeZambianPhone(phone: string): string {
  const digits = phone.replace(/[\s()+-]/g, "");
  const canonical = /^0[679]\d{8}$/.test(digits) ? `260${digits.slice(1)}` : digits;
  if (!/^260[679]\d{8}$/.test(canonical)) throw new ProviderError("Lipila", "rejected", "Enter a valid Zambian mobile number");
  return canonical;
}
export function lipilaState(status: unknown): LipilaStatusResult["status"] {
  switch (String(status).toUpperCase()) {
    case "SUCCESSFUL": case "SUCCESS": case "COMPLETED": return "SUCCESS";
    case "FAILED": case "CANCELLED": return "FAILED";
    case "PENDING": case "PROCESSING": case "INITIATED": return "PENDING";
    default: throw new ProviderError("Lipila", "unknown", "unrecognized payment status");
  }
}
export function validateLipilaEvidence(
  result: LipilaStatusResult, expected: { referenceId: string; amountZmw: number; phone: string; type: "Collection" | "Disbursement" },
): void {
  if (result.referenceId !== expected.referenceId || result.currency !== "ZMW"
    || result.type.toLowerCase() !== expected.type.toLowerCase()
    || !Number.isFinite(result.amount) || result.amount <= 0
    || Math.abs(result.amount * 100 - Math.round(expected.amountZmw * 100)) > 0.0001
    || normalizeZambianPhone(result.phoneNumber) !== normalizeZambianPhone(expected.phone)) {
    throw new ProviderError("Lipila", "unknown", "payment evidence does not match the original request");
  }
}
export function createLipilaClient(config: { lipilaApiKey?: string; lipilaBaseUrl?: string }) {
  const base = (config.lipilaBaseUrl || "https://api.lipila.dev").replace(/\/$/, "");
  // A misconfigured origin must never receive credentials.
  if (!["https://api.lipila.dev", "https://blz.lipila.io", "https://api.lipila.io"].includes(base)) {
    throw new ProviderError("Lipila", "rejected", "unsupported API origin");
  }
  const headers = { accept: "application/json", "Content-Type": "application/json", "x-api-key": config.lipilaApiKey ?? "" };
  async function initiate(req: LipilaPaymentRequest, type: "collections" | "disbursements"): Promise<LipilaTransactionResult> {
    const phone = normalizeZambianPhone(req.phone);
    const amount = Math.round(req.amountZmw * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0 || !req.externalId) throw new ProviderError("Lipila", "rejected", "Invalid amount or reference");
    const json = await providerJson("Lipila", `${base}/api/v1/${type}/mobile-money`, {
      method: "POST", headers,
      body: JSON.stringify({
        amount, currency: "ZMW", accountNumber: phone, referenceId: req.externalId,
        narration: req.narration ?? (type === "collections" ? "UStack Bitcoin deposit" : "UStack payout"),
        ...(req.email ? { email: req.email } : {}),
      }),
    }, true);
    if (typeof json.identifier !== "string" || json.referenceId !== req.externalId) {
      throw new ProviderError("Lipila", "unknown", "missing or mismatched transaction identity");
    }
    const status = lipilaState(json.status);
    return {
      transactionId: json.identifier, externalId: json.referenceId, status,
      message: status === "FAILED" ? "Payment could not be completed" : "Payment requested — awaiting confirmation",
    };
  }
  return {
    requestPayment: (req: LipilaPaymentRequest) => initiate(req, "collections"),
    disburseFunds: (req: LipilaPaymentRequest) => initiate(req, "disbursements"),
    async getLipilaStatus(referenceId: string, type: "collections" | "disbursements" = "collections"): Promise<LipilaStatusResult> {
      if (!referenceId) throw new ProviderError("Lipila", "rejected", "transaction reference required");
      const json = await providerJson("Lipila",
        `${base}/api/v1/${type}/check-status?${new URLSearchParams({ referenceId })}`, { headers });
      if (json.referenceId !== referenceId || typeof json.identifier !== "string") {
        throw new ProviderError("Lipila", "unknown", "transaction identity mismatch");
      }
      if (json.currency !== "ZMW" || typeof json.amount !== "number" || !Number.isFinite(json.amount)
        || typeof json.accountNumber !== "string" || typeof json.type !== "string") {
        throw new ProviderError("Lipila", "unknown", "invalid transaction details");
      }
      return {
        transactionId: json.identifier, referenceId: json.referenceId, status: lipilaState(json.status),
        amount: json.amount, currency: json.currency, phoneNumber: json.accountNumber, type: json.type,
      };
    },
  };
}
