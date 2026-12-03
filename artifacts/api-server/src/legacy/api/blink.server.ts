import { createBlinkClient } from "@workspace/payment-safety";
import { getServerConfig } from "../config.server.ts";
import * as store from "../db/index.server.ts";
import { validateScheduledContribution } from "./stack-contributions.server.ts";

export type { Invoice } from "@workspace/payment-safety";
const client = () => createBlinkClient(getServerConfig(), store);
export const getBlinkBalance = () => client().getBlinkBalance();
export const getLightningInvoiceStatus = (invoice: string) => client().getLightningInvoiceStatus(invoice);
export const reconcileLightningInvoice = (hash: string, userId?: string) => client().reconcileInvoice(hash, userId);
export const getOnChainFee = (address: string, amount: number) => client().getOnChainFee(address, amount);
export const payLightningInvoice = (user: string, invoice: string, amount: number, transactionId?: string) =>
  client().payLightningInvoice(user, invoice, amount, transactionId);
export const payLightningAddress = (user: string, address: string, amount: number, transactionId?: string) =>
  client().payLightningAddress(user, address, amount, transactionId);
export const payOnChain = (user: string, address: string, amount: number, transactionId?: string) =>
  client().payOnChain(user, address, amount, transactionId);
export const confirmMockPayment = (hash: string, userId?: string) => client().confirmMockPayment(hash, userId);
export async function createLightningInvoice(
  user: string, amount: number, memo?: string, vault?: string, contribution?: string,
) {
  if (contribution) {
    if (!vault) throw new Error("Scheduled contribution requires a Stack Vault destination");
    await validateScheduledContribution(contribution, user, vault);
  }
  return client().createLightningInvoice(user, amount, memo, vault, contribution);
}
