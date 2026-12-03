import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPaymentActions } from "@workspace/payment-safety";
import { verifyToken } from "../auth.server";
import * as store from "../db/index.server";
import { getServerConfig } from "../config.server";
import { createLightningInvoice, getOnChainFee, reconcileLightningInvoice, confirmMockPayment } from "./blink.server";
import { prepareWithdrawal } from "./withdrawal.service";
import { validateScheduledContribution } from "./stack-contributions.server";

const actions = () => createPaymentActions(getServerConfig(), store, prepareWithdrawal, validateScheduledContribution);
async function user(token: string) {
  const payload = await verifyToken(token);
  if (!payload) throw new Error("Unauthorized");
  return payload.sub;
}
const auth = { token: z.string() };
const payment = { ...auth, amountSats: z.number().int().positive().safe(), requestId: z.string().uuid() };
const contribution = { vaultId: z.string().uuid().optional(), scheduledContributionId: z.string().uuid().optional() };
export const createInvoice = createServerFn({ method: "POST" })
  .validator(z.object({ ...auth, amountSats: z.number().int().positive().safe(), memo: z.string().max(250).optional(), ...contribution }))
  .handler(async ({ data }) => createLightningInvoice(await user(data.token), data.amountSats, data.memo, data.vaultId, data.scheduledContributionId));
export const sendPayment = createServerFn({ method: "POST" })
  .validator(z.object({ ...payment, paymentRequest: z.string().trim().min(1).max(5000) }))
  .handler(async ({ data }) => actions().withdraw({ ...data, userId: await user(data.token), method: "lightning", destination: data.paymentRequest }));
export const estimateOnChainFee = createServerFn({ method: "POST" })
  .validator(z.object({ ...auth, address: z.string().min(1), amountSats: z.number().int().positive().safe() }))
  .handler(async ({ data }) => { await user(data.token); return { feeSats: await getOnChainFee(data.address, data.amountSats) }; });
export const sendOnChainPayment = createServerFn({ method: "POST" })
  .validator(z.object({ ...payment, address: z.string().trim().min(1).max(200) }))
  .handler(async ({ data }) => actions().withdraw({ ...data, userId: await user(data.token), method: "onchain", destination: data.address }));
export const checkInvoiceStatus = createServerFn({ method: "POST" })
  .validator(z.object({ ...auth, paymentHash: z.string().min(1) }))
  .handler(async ({ data }) => reconcileLightningInvoice(data.paymentHash, await user(data.token)));
export const confirmMockInvoice = createServerFn({ method: "POST" })
  .validator(z.object({ ...auth, paymentHash: z.string().min(1) }))
  .handler(async ({ data }) => { await confirmMockPayment(data.paymentHash, await user(data.token)); return { ok: true }; });
export const mobileMoneyPayout = createServerFn({ method: "POST" })
  .validator(z.object({ ...payment, phone: z.string(), provider: z.enum(["airtel", "mtn", "zamtel"]), fullName: z.string().optional() }))
  .handler(async ({ data }) => actions().withdraw({ ...data, userId: await user(data.token), method: "mobile_money", destination: data.phone }));
export const mobileMoneySend = createServerFn({ method: "POST" })
  .validator(z.object({ ...payment, phone: z.string(), provider: z.enum(["airtel", "mtn", "zamtel"]), ...contribution }))
  .handler(async ({ data }) => actions().mobileDeposit({ ...data, userId: await user(data.token) }));
export const checkMomoStatus = createServerFn({ method: "POST" })
  .validator(z.object({ ...auth, lipilaTransactionId: z.string() }))
  .handler(async ({ data }) => actions().checkMobile(await user(data.token), data.lipilaTransactionId));
