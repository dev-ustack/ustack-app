import {
  deliverPendingPriceShieldPushes,
  getPriceShieldConfig,
  markPriceFeedStale,
  runPriceShieldTick,
} from "./price-shield.server";

let started = false;

async function runNextTick() {
  try {
    const snapshot = await runPriceShieldTick();
    console.log(
      `[price-loop] Blink BTC/USD $${snapshot.priceUsd.toFixed(2)}, 24h change ${snapshot.change24hPct?.toFixed(2) ?? "unavailable"}%`,
    );
  } catch (error) {
    console.error("[price-loop] Blink price tick failed; no PriceShield action was taken:", error);
    try {
      const code = error instanceof Error && error.message.includes("(503)")
        ? "blink_http_503"
        : error instanceof Error && error.message.includes("stale")
          ? "blink_stale_timestamp"
          : "blink_unavailable_or_invalid";
      await markPriceFeedStale(code);
    } catch (markError) {
      console.error("[price-loop] Could not mark cached market data stale:", markError);
    }
  }
  try {
    await deliverPendingPriceShieldPushes();
  } catch (error) {
    console.error("[price-loop] PriceShield push outbox processing failed:", error);
  }

  let intervalSeconds = 60;
  try {
    const config = await getPriceShieldConfig();
    if (config) intervalSeconds = Math.max(30, Number(config.monitoring_interval_seconds) || 60);
  } catch (error) {
    console.error("[price-loop] Could not read PriceShield polling interval:", error);
  }
  setTimeout(() => void runNextTick(), intervalSeconds * 1000);
}

export function startPriceLoop() {
  if (started) return;
  started = true;
  console.log("[price-loop] Starting Blink BTC price monitoring (default interval: 60s)");
  void runNextTick();
}
