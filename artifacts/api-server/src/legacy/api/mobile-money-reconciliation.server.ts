import { reconcileMobilePayment } from "@workspace/payment-safety";
import * as store from "../db/index.server.ts";
import { getServerConfig } from "../config.server.ts";
import { transferReserveToMain } from "./reserve.server.ts";
import { logger } from "../../lib/logger";

export interface MobileMoneyDepositRow {
  id: string; user_id: string; amount_sats: string; status: string; vault_id: string | null;
  metadata: unknown; scheduled_contribution_id: string | null;
}
export const reconcileMobileMoneyTransaction = (id: string) =>
  reconcileMobilePayment(store, getServerConfig(), id, transferReserveToMain);
export const settleMobileMoneyDeposit = (tx: MobileMoneyDepositRow, _prefix?: string) =>
  reconcileMobileMoneyTransaction(tx.id);
let started = false;
let running = false;
export async function reconcilePendingMobileMoneyDeposits(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const rows = await store.query<{ id: string }>(
      `SELECT id FROM transactions WHERE method='mobile_money' AND type IN ('deposit','send')
       AND status IN ('pending','processing','initiated')
       AND created_at<NOW()-INTERVAL '15 seconds' ORDER BY updated_at ASC LIMIT 25`,
    );
    for (const row of rows) {
      try { await reconcileMobileMoneyTransaction(row.id); }
      catch { logger.warn({ transactionId: row.id }, "Mobile-money confirmation unavailable; retained for reconciliation"); }
    }
  } catch { logger.error("Mobile-money reconciliation unavailable"); }
  finally { running = false; }
}
export function startMobileMoneyReconciliation(): void {
  if (started) return;
  started = true;
  void reconcilePendingMobileMoneyDeposits();
  setInterval(() => void reconcilePendingMobileMoneyDeposits(), 60_000);
}
