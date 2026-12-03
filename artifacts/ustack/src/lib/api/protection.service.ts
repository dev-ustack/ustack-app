/**
 * Compatibility entry point for old maintenance callers.
 * PriceShield V1 is alert-only; price ticks must never invoke treasury swaps.
 * The backend price loop uses price-shield.server instead.
 */
export async function evaluateProtection(_currentPriceUsd: number): Promise<void> {
  console.warn("[protection] Legacy automatic treasury swaps are disabled.");
}
