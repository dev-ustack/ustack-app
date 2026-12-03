export interface HistoricalPricePoint {
  timestamp: number;
  priceUsd: number;
}

export function calculatePriceChangePct(currentPrice: number, referencePrice: number): number {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0
    || !Number.isFinite(referencePrice) || referencePrice <= 0) {
    throw new Error("Both prices must be positive finite values");
  }
  return ((currentPrice - referencePrice) / referencePrice) * 100;
}

export function select24HourReference(
  points: HistoricalPricePoint[],
  targetTimestamp: number,
  toleranceSeconds: number,
): HistoricalPricePoint | null {
  const candidate = points
    .filter((point) => Number.isFinite(point.timestamp)
      && Number.isFinite(point.priceUsd) && point.priceUsd > 0)
    .sort((a, b) => Math.abs(a.timestamp - targetTimestamp) - Math.abs(b.timestamp - targetTimestamp))[0];
  return candidate && Math.abs(candidate.timestamp - targetTimestamp) <= toleranceSeconds
    ? candidate
    : null;
}

export function shouldTriggerPriceShield(change24hPct: number, downsideThresholdPct: number, armed: boolean): boolean {
  return armed && change24hPct <= -downsideThresholdPct;
}

export function shouldRearmPriceShield(change24hPct: number, recoveryThresholdPct: number): boolean {
  return change24hPct > -recoveryThresholdPct;
}

export function isBtcPriceStale(fetchedAt: string | Date | null, now = Date.now(), maxAgeMs = 120_000): boolean {
  if (!fetchedAt) return true;
  const timestamp = new Date(fetchedAt).getTime();
  return !Number.isFinite(timestamp) || now - timestamp >= maxAgeMs;
}
