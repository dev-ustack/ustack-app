import { reconcileMobilePayment } from "@workspace/payment-safety";
import * as store from "../db/index.server.ts";
import { getServerConfig } from "../config.server.ts";
import { transferReserveToMain } from "./reserve.server.ts";

export interface MobileMoneyDepositRow {
  id: string; user_id: string; amount_sats: string; status: string; vault_id: string | null;
  metadata: unknown; scheduled_contribution_id: string | null;
}
export const reconcileMobileMoneyTransaction = (id: string) =>
  reconcileMobilePayment(store, getServerConfig(), id, transferReserveToMain);
export const settleMobileMoneyDeposit = (tx: MobileMoneyDepositRow, _prefix?: string) =>
  reconcileMobileMoneyTransaction(tx.id);
// Background job startup is exclusively owned by the API service.
