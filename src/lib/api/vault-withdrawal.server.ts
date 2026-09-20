import { withTransaction } from "../db/index.server.ts";
import { calculateHodlTapOut } from "../hodl-penalty.ts";

interface VaultRow {
  id: string;
  user_id: string;
  name: string;
  vault_type: "stack" | "hodl";
  current_sats: string | number;
  goal_sats: string | number;
  locked_until: string | null;
  created_at: string;
  commitment_months: number | null;
  withdrawal_penalty_pct: number | string | null;
}

interface WalletRow {
  vault_sats: string | number;
}

export interface VaultWithdrawalInput {
  userId: string;
  vaultId: string;
  amountSats: number;
  requestId?: string;
}

export interface VaultWithdrawalResult {
  ok: true;
  transactionId: string;
  net: number;
  penalty: number;
  penaltyPct: number;
  progress: number;
  commitmentMonths: number | null;
  commitmentStartAt: string;
  maturityAt: string | null;
  status: "confirmed";
}

function parseMetadata(metadata: unknown): Record<string, unknown> {
  if (!metadata) return {};
  if (typeof metadata === "string") {
    try {
      return JSON.parse(metadata) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return metadata as Record<string, unknown>;
}

function existingWithdrawalResult(
  row: { id: string; metadata: unknown },
  vault: VaultRow,
): VaultWithdrawalResult {
  const metadata = parseMetadata(row.metadata);
  return {
    ok: true,
    transactionId: row.id,
    net: Number(metadata.netSats ?? metadata.net ?? 0),
    penalty: Number(metadata.penaltySats ?? metadata.penalty ?? 0),
    penaltyPct: Number(metadata.penaltyPct ?? 0),
    progress: Number(metadata.progress ?? 1),
    commitmentMonths: vault.commitment_months == null ? null : Number(vault.commitment_months),
    commitmentStartAt: vault.created_at,
    maturityAt: vault.locked_until,
    status: "confirmed",
  };
}

export async function withdrawFromVaultAtomic(
  input: VaultWithdrawalInput,
): Promise<VaultWithdrawalResult> {
  if (!Number.isInteger(input.amountSats) || input.amountSats <= 0) {
    throw new Error("Withdrawal amount must be a positive whole number of sats");
  }

  const externalId = input.requestId ? `vault-withdraw:${input.requestId}` : null;

  return withTransaction(async (db) => {
    const vault = await db.queryOne<VaultRow>(
      `SELECT * FROM vaults
       WHERE id=$1 AND user_id=$2 AND status='active'
       FOR UPDATE`,
      [input.vaultId, input.userId],
    );
    if (!vault) throw new Error("Vault not found");

    if (externalId) {
      const existing = await db.queryOne<{ id: string; metadata: unknown }>(
        `SELECT id, metadata FROM transactions
         WHERE external_id=$1 AND user_id=$2 AND vault_id=$3 AND type='vault_withdraw'
         LIMIT 1`,
        [externalId, input.userId, input.vaultId],
      );
      if (existing) return existingWithdrawalResult(existing, vault);
    }

    const currentSats = Number(vault.current_sats);
    if (currentSats < input.amountSats) {
      throw new Error("Insufficient vault balance");
    }

    const wallet = await db.queryOne<WalletRow>(
      `SELECT vault_sats FROM wallets WHERE user_id=$1 FOR UPDATE`,
      [input.userId],
    );
    if (!wallet || Number(wallet.vault_sats) < input.amountSats) {
      throw new Error("Insufficient vault balance");
    }

    let penalty = 0;
    let penaltyPct = 0;
    let progress = 1;

    if (vault.vault_type === "hodl") {
      const calculation = calculateHodlTapOut(
        input.amountSats,
        vault.created_at,
        vault.locked_until,
      );
      penalty = calculation.penaltySats;
      penaltyPct = calculation.penaltyPct;
      progress = calculation.progress;
    } else {
      const goalSats = Number(vault.goal_sats);
      const penaltyRate = Number(vault.withdrawal_penalty_pct ?? 0);
      if (goalSats > 0 && currentSats / goalSats < 1 && penaltyRate > 0) {
        penalty = Math.floor(input.amountSats * penaltyRate / 100);
        penaltyPct = penaltyRate;
      }
    }

    const net = input.amountSats - penalty;
    const metadata = {
      // Keep the existing Stack metadata keys stable.
      penalty,
      net,
      penaltySats: penalty,
      penaltyPct,
      netSats: net,
      progress,
      commitmentMonths: vault.commitment_months == null ? null : Number(vault.commitment_months),
      commitmentStartAt: vault.created_at,
      maturityAt: vault.locked_until,
    };

    await db.execute(
      `UPDATE vaults
       SET current_sats=current_sats-$1, updated_at=NOW()
       WHERE id=$2 AND user_id=$3 AND current_sats >= $1`,
      [input.amountSats, input.vaultId, input.userId],
    );
    await db.execute(
      `UPDATE wallets
       SET available_sats=available_sats+$1,
           vault_sats=vault_sats-$2,
           updated_at=NOW()
       WHERE user_id=$3 AND vault_sats >= $2`,
      [net, input.amountSats, input.userId],
    );

    const withdrawal = await db.queryOne<{ id: string }>(
      `INSERT INTO transactions(
         user_id, vault_id, type, amount_sats, status, method, metadata, external_id
       )
       VALUES($1,$2,'vault_withdraw',$3,'confirmed','internal',$4,$5)
       RETURNING id`,
      [input.userId, input.vaultId, input.amountSats, JSON.stringify(metadata), externalId],
    );
    if (!withdrawal) throw new Error("Unable to record vault withdrawal");

    if (vault.vault_type === "hodl") {
      await db.execute(
        `INSERT INTO transactions(user_id, vault_id, type, amount_sats, status, method, metadata)
         VALUES($1,$2,'vault_penalty',$3,'confirmed','internal',$4)`,
        [
          input.userId,
          input.vaultId,
          penalty,
          JSON.stringify({
            ...metadata,
            parentTransactionId: withdrawal.id,
            accountingEvent: "hodl_tap_out_penalty",
          }),
        ],
      );
    }

    const title = `Withdrew ${net.toLocaleString()} sats from ${vault.name}`;
    const detail = penalty > 0
      ? `${penaltyPct.toFixed(2).replace(/\.?0+$/, "")}% penalty · ${penalty.toLocaleString()} sats`
      : vault.name;
    await db.execute(
      `INSERT INTO activity_logs(user_id, action, title, meta)
       VALUES($1,'vault_withdraw',$2,$3)`,
      [input.userId, title, detail],
    );

    return {
      ok: true,
      transactionId: withdrawal.id,
      net,
      penalty,
      penaltyPct,
      progress,
      commitmentMonths: vault.commitment_months == null ? null : Number(vault.commitment_months),
      commitmentStartAt: vault.created_at,
      maturityAt: vault.locked_until,
      status: "confirmed",
    };
  });
}