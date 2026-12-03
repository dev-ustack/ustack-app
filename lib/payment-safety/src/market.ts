export function validMarketSnapshot(snapshot: {
  priceUsd: number; priceZmw: number; change24hPct: number | null;
  referencePriceUsd: number | null; referenceAt: string | null; observedAt: string;
}, now = Date.now()): boolean {
  const observed = Date.parse(snapshot.observedAt);
  const reference = Date.parse(snapshot.referenceAt ?? "");
  if (!Number.isFinite(observed) || now - observed > 120_000 || observed - now > 30_000
    || !Number.isFinite(reference) || Math.abs(observed - reference - 86_400_000) > 90 * 60_000
    || !Number.isFinite(snapshot.priceUsd) || snapshot.priceUsd <= 0
    || !Number.isFinite(snapshot.priceZmw) || snapshot.priceZmw <= 0
    || !Number.isFinite(snapshot.referencePriceUsd) || !snapshot.referencePriceUsd || snapshot.referencePriceUsd <= 0
    || snapshot.change24hPct === null || !Number.isFinite(snapshot.change24hPct)) return false;
  const calculated = (snapshot.priceUsd - snapshot.referencePriceUsd) / snapshot.referencePriceUsd * 100;
  return Math.abs(calculated - snapshot.change24hPct) < 0.000001;
}
