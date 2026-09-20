export interface HodlTapOutCalculation {
  progress: number;
  penaltyPct: number;
  penaltySats: number;
  netSats: number;
}

export function calculateHodlTapOut(
  amountSats: number,
  commitmentStartAt: string,
  maturityAt: string | null,
): HodlTapOutCalculation {
  const startMs = new Date(commitmentStartAt).getTime();
  const maturityMs = maturityAt ? new Date(maturityAt).getTime() : startMs;
  const nowMs = Date.now();
  const progress = !maturityAt || !Number.isFinite(startMs) || !Number.isFinite(maturityMs) || maturityMs <= startMs
    ? 1
    : Math.min(1, Math.max(0, (nowMs - startMs) / (maturityMs - startMs)));
  const penaltyRatio = progress >= 1 ? 0 : 0.5 * Math.pow(1 - progress, 1.5);
  const penaltySats = penaltyRatio > 0
    ? Math.min(amountSats, Math.max(1, Math.ceil(amountSats * penaltyRatio)))
    : 0;

  return {
    progress,
    penaltyPct: penaltyRatio * 100,
    penaltySats,
    netSats: amountSats - penaltySats,
  };
}

export function formatPenaltyPct(pct: number): string {
  if (pct <= 0) return '0%';
  if (pct >= 50) return '50%';
  return `${pct.toFixed(2).replace(/\.?0+$/, '')}%`;
}