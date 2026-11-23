import { query, queryOne, execute, withTransaction } from "../db/index.server";
import { getLipilaStatus } from "./lipila.server";
import { transferReserveToMain } from "./reserve.server";
import { markScheduledContributionFailed } from "./stack-contributions.server";

const RECONCILIATION_INTERVAL_MS = Number(
  process.env.MOMO_RECONCILIATION_INTERVAL_MS ?? "60000",
);
const RECONCILIATION_BATCH_SIZE = Number(
  process.env.MOMO_RECONCILIATION_BATCH_SIZE ?? "25",
);
const STALE_PROCESSING_MINUTES = Number(
  process.env.MOMO_RECONCILIATION_STALE_MINUTES ?? "10",
);

type DepositStatus = "pending" | "processing" | "confirmed" | "failed";

export interface MobileMoneyDepositRow {
  id: string;
  user_id: string;
  amount_sats: string;
  status: DepositStatus;
  vault_id: string | null;
  metadata: unknown;
  scheduled_contribution_id: string | null;
}

interface SettlementResult {
  status: DepositStatus;
  amountSats: number;
}

function readMetadata(metadata: unknown): {
  externalId?: string;
  lipilaTransactionId?: string;
  vaultId?: string;
} {
  if (!metadata) return {};
  if (typeof metadata === "object") return metadata as ReturnType<typeof readMetadata>;
  try {
    return JSON.parse(String(metadata)) as ReturnType<typeof readMetadata>;
  } catch {
    return {};
  }
}

/**
 * Claims and settles one successful Mobile Money deposit.
 *
 * The claim is atomic and the Reserve→Main transfer is idempotent by transaction ID.
 * If Blink or the database fails, the transaction is returned to pending so a later
 * worker pass or mobile poll can retry it.
 */
export async function settleMobileMoneyDeposit(
  tx: MobileMoneyDepositRow,
  logPrefix = "[momo-settlement]",
): Promise<SettlementResult> {
  const amountSats = Number(tx.amount_sats);
  const metadata = readMetadata(tx.metadata);
  const vaultId = tx.vault_id ?? metadata.vaultId ?? null;

  const claimed = await queryOne<{ id: string }>(
    `UPDATE transactions SET status='processing', updated_at=NOW()
     WHERE id=$1 AND status='pending' RETURNING id`,
    [tx.id],
  );

  if (!claimed) {
    const current = await queryOne<{ status: DepositStatus }>(
      `SELECT status FROM transactions WHERE id=$1`,
      [tx.id],
    );
    return {
      status: current?.status ?? "processing",
      amountSats,
    };
  }

  try {
    const priceRow = await queryOne<{ price_zmw: string; price_usd: string }>(
      `SELECT price_zmw, price_usd FROM btc_prices ORDER BY fetched_at DESC LIMIT 1`,
    );
    const rateZmw = priceRow ? Number(priceRow.price_zmw) : null;
    const rateUsd = priceRow ? Number(priceRow.price_usd) : null;

    await transferReserveToMain(
      amountSats,
      `MoMo deposit for user ${tx.user_id.slice(0, 8)}`,
      tx.id,
      rateZmw,
      rateUsd,
    );

    await withTransaction(async (db) => {
      await db.execute(
        `UPDATE transactions
         SET status='confirmed', source_wallet='reserve', destination_wallet='main',
             external_id=COALESCE($1, external_id),
             exchange_rate_zmw=$2, exchange_rate_usd=$3, updated_at=NOW()
         WHERE id=$4`,
        [metadata.externalId ?? null, rateZmw, rateUsd, tx.id],
      );

      if (vaultId) {
        const vault = await db.queryOne<{ id: string }>(
          `SELECT id FROM vaults WHERE id=$1 AND user_id=$2 AND status='active'`,
          [vaultId, tx.user_id],
        );
        if (!vault) throw new Error(`Active vault ${vaultId} not found for deposit ${tx.id}`);

        await db.execute(
          `UPDATE wallets SET vault_sats=vault_sats+$1, updated_at=NOW() WHERE user_id=$2`,
          [amountSats, tx.user_id],
        );
        await db.execute(
          `UPDATE vaults
           SET current_sats=current_sats+$1, last_deposit_at=NOW(), updated_at=NOW()
           WHERE id=$2 AND user_id=$3 AND status='active'`,
          [amountSats, vaultId, tx.user_id],
        );
        await db.execute(
          `INSERT INTO activity_logs(user_id,action,title,meta)
           VALUES($1,'vault_deposit',$2,$3)`,
          [
            tx.user_id,
            `Added ${amountSats.toLocaleString()} sats to vault`,
            JSON.stringify({ txId: tx.id, amountSats, vaultId }),
          ],
        );
        await db.execute(
          `INSERT INTO notifications(user_id,kind,title,body)
           VALUES($1,'deposit',$2,$3)`,
          [
            tx.user_id,
            "Vault deposit confirmed",
            `Your MoMo deposit of ${amountSats.toLocaleString()} sats has been added to your vault.`,
          ],
        );
      } else {
        await db.execute(
          `UPDATE wallets SET available_sats=available_sats+$1, updated_at=NOW() WHERE user_id=$2`,
          [amountSats, tx.user_id],
        );
        await db.execute(
          `INSERT INTO activity_logs(user_id,action,title,meta)
           VALUES($1,'deposit',$2,$3)`,
          [
            tx.user_id,
            `Added ${amountSats.toLocaleString()} sats`,
            JSON.stringify({ txId: tx.id, amountSats }),
          ],
        );
        await db.execute(
          `INSERT INTO notifications(user_id,kind,title,body)
           VALUES($1,'deposit',$2,$3)`,
          [
            tx.user_id,
            "Deposit confirmed",
            `Your MoMo deposit of ${amountSats.toLocaleString()} sats has been confirmed.`,
          ],
        );
      }
      if (tx.scheduled_contribution_id) {
        await db.execute(
          `UPDATE scheduled_contributions
           SET status='completed',actual_amount_sats=$1,updated_at=NOW()
           WHERE id=$2 AND status='pending'`,
          [amountSats, tx.scheduled_contribution_id],
        );
      }
    });

    console.log(
      `${logPrefix} Settled ${tx.id}: ${amountSats} sats → user ${tx.user_id.slice(0, 8)}`,
    );
    return { status: "confirmed", amountSats };
  } catch (error) {
    console.error(`${logPrefix} Settlement failed for ${tx.id}; retrying:`, error);
    await execute(
      `UPDATE transactions SET status='pending', updated_at=NOW()
       WHERE id=$1 AND status='processing'`,
      [tx.id],
    );
    return { status: "pending", amountSats };
  }
}

async function reconcileBatch(): Promise<void> {
  const deposits = await query<MobileMoneyDepositRow>(
    `SELECT id, user_id, amount_sats, status, vault_id, metadata, scheduled_contribution_id
     FROM transactions
     WHERE type='deposit'
       AND method='mobile_money'
       AND (
         status='pending'
         OR (
           status='processing'
           AND updated_at < NOW() - ($1::int * INTERVAL '1 minute')
         )
       )
     ORDER BY created_at ASC
     LIMIT $2`,
    [STALE_PROCESSING_MINUTES, RECONCILIATION_BATCH_SIZE],
  );

  if (deposits.length === 0) return;
  console.log(`[momo-reconciliation] Checking ${deposits.length} pending deposit(s)`);

  for (const tx of deposits) {
    try {
      // A crashed process can leave a row in processing. Only reclaim it after
      // the stale window, then let the normal pending flow handle it.
      if (tx.status === "processing") {
        const reset = await queryOne<{ id: string }>(
          `UPDATE transactions SET status='pending', updated_at=NOW()
           WHERE id=$1 AND status='processing'
             AND updated_at < NOW() - ($2::int * INTERVAL '1 minute')
           RETURNING id`,
          [tx.id, STALE_PROCESSING_MINUTES],
        );
        if (!reset) continue;
        tx.status = "pending";
      }

      const metadata = readMetadata(tx.metadata);
      const lipilaId = metadata.lipilaTransactionId ?? metadata.externalId;
      if (!lipilaId) {
        console.warn(`[momo-reconciliation] ${tx.id} has no Lipila transaction ID`);
        continue;
      }

      let lipilaStatus: "PENDING" | "SUCCESS" | "FAILED";
      try {
        lipilaStatus = (await getLipilaStatus(lipilaId)).status;
      } catch (error) {
        // Network/API errors are temporary. Leave the row pending for the next pass.
        console.warn(`[momo-reconciliation] Lipila status failed for ${tx.id}; will retry:`, error);
        continue;
      }

      if (lipilaStatus === "PENDING") continue;

      if (lipilaStatus === "FAILED") {
        const failed = await queryOne<{ id: string }>(
          `UPDATE transactions SET status='failed', updated_at=NOW()
           WHERE id=$1 AND status='pending' RETURNING id`,
          [tx.id],
        );
        if (failed) {
          await markScheduledContributionFailed(tx.scheduled_contribution_id);
          await execute(
            `INSERT INTO notifications(user_id,kind,title,body)
             VALUES($1,'failed',$2,$3)`,
            [
              tx.user_id,
              "Deposit failed",
              "Your Mobile Money deposit could not be completed. Please try again.",
            ],
          );
          console.log(`[momo-reconciliation] Marked ${tx.id} failed`);
        }
        continue;
      }

      await settleMobileMoneyDeposit(tx, "[momo-reconciliation]");
    } catch (error) {
      // One malformed or unavailable transaction must not stop the batch.
      console.error(`[momo-reconciliation] Unexpected error for ${tx.id}; will retry:`, error);
    }
  }
}

let started = false;
let running = false;

export async function reconcilePendingMobileMoneyDeposits(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await reconcileBatch();
  } catch (error) {
    console.error("[momo-reconciliation] Batch failed; next interval will retry:", error);
  } finally {
    running = false;
  }
}

export function startMobileMoneyReconciliation(): void {
  if (started) return;
  started = true;
  console.log(
    `[momo-reconciliation] Starting — checking pending deposits every ${RECONCILIATION_INTERVAL_MS}ms`,
  );
  void reconcilePendingMobileMoneyDeposits();
  setInterval(() => void reconcilePendingMobileMoneyDeposits(), RECONCILIATION_INTERVAL_MS);
}