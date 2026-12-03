import { reconcileBlinkWithdrawal } from "@workspace/payment-safety";
import * as store from "../db/index.server.ts";
import { getServerConfig } from "../config.server.ts";
import { reconcileLightningInvoice } from "./blink.server.ts";
import { logger } from "../../lib/logger";

let running = false;
export async function recoverStuckWithdrawals(): Promise<void> {
  if (running) return;
  running = true;
  try {
    // Historical initiated rows may have reached a provider before a crash.
    // Never turn an age threshold into an automatic refund.
    await store.execute(
      `UPDATE transactions SET status='pending',
       metadata=COALESCE(metadata,'{}'::jsonb) || '{"requiresReconciliation":true}'::jsonb
       WHERE type IN ('withdraw','send') AND status='initiated'
         AND created_at<NOW()-INTERVAL '5 minutes'`,
    );
    const rows = await store.query<{ id: string; type: string; lightning_payment_hash: string | null }>(
      `SELECT id,type,lightning_payment_hash FROM transactions
       WHERE method IN ('lightning','onchain') AND status IN ('pending','processing')
         AND created_at<NOW()-INTERVAL '15 seconds'
       ORDER BY updated_at ASC LIMIT 25`,
    );
    for (const row of rows) {
      try {
        if (row.type === "deposit" && row.lightning_payment_hash) await reconcileLightningInvoice(row.lightning_payment_hash);
        else if (row.type === "withdraw") await reconcileBlinkWithdrawal(store, getServerConfig(), row.id);
      } catch { logger.warn({ transactionId: row.id }, "Blink payment retained pending authoritative confirmation"); }
      await store.execute(`UPDATE transactions SET updated_at=NOW() WHERE id=$1 AND status IN ('pending','processing')`, [row.id]);
    }
  } catch { logger.error("Blink payment reconciliation unavailable"); }
  finally { running = false; }
}
