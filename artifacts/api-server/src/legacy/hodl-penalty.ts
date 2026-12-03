export const HODL_COMMITMENT_MONTHS = [3, 6, 12, 18, 24] as const;

export type HodlCommitmentMonths = (typeof HODL_COMMITMENT_MONTHS)[number];

export function addHodlCommitmentMonths(start: Date, months: number): Date {
  const maturity = new Date(start);
  maturity.setUTCMonth(maturity.getUTCMonth() + months);
  return maturity;
}

export interface HodlTapOutCalculation {
  progress: number;
  penaltyRatio: number;
  penaltyPct: number;
  penaltySats: number;
  netSats: number;
}

function clampProgress(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function calculateHodlProgress(
  commitmentStartAt: string | Date,
  maturityAt: string | Date | null,
  now: string | Date = new Date(),
): number {
  if (!maturityAt) return 1;

  const startMs = new Date(commitmentStartAt).getTime();
  const maturityMs = new Date(maturityAt).getTime();
  const nowMs = new Date(now).getTime();

  if (![startMs, maturityMs, nowMs].every(Number.isFinite) || maturityMs <= startMs) {
    return nowMs >= maturityMs ? 1 : 0;
  }

  return clampProgress((nowMs - startMs) / (maturityMs - startMs));
}

export function calculateHodlTapOut(
  amountSats: number,
  commitmentStartAt: string | Date,
  maturityAt: string | Date | null,
  now: string | Date = new Date(),
): HodlTapOutCalculation {
  if (!Number.isInteger(amountSats) || amountSats <= 0) {
    throw new Error("Tap-out amount must be a positive whole number of sats");
  }

  const progress = calculateHodlProgress(commitmentStartAt, maturityAt, now);
  const penaltyRatio = progress >= 1 ? 0 : 0.5 * Math.pow(1 - progress, 1.5);
  const penaltyPct = penaltyRatio * 100;

  // Sats are indivisible. Round penalties upward while the penalty is non-zero
  // so a tiny early penalty cannot be bypassed through fractional rounding.
  const penaltySats = penaltyRatio > 0
    ? Math.min(amountSats, Math.max(1, Math.ceil(amountSats * penaltyRatio)))
    : 0;

  return {
    progress,
    penaltyRatio,
    penaltyPct,
    penaltySats,
    netSats: amountSats - penaltySats,
  };
}

export function formatHodlPenaltyPct(penaltyPct: number): string {
  if (penaltyPct <= 0) return "0%";
  if (penaltyPct >= 50) return "50%";
  return `${penaltyPct.toFixed(2).replace(/\.?0+$/, "")}%`;
}