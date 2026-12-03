import assert from "node:assert/strict";
import test from "node:test";
import {
  calculatePriceChangePct,
  isBtcPriceStale,
  select24HourReference,
  shouldRearmPriceShield,
  shouldTriggerPriceShield,
} from "../src/lib/price-shield-math.ts";

test("calculates positive and negative BTC/USD movement in percent", () => {
  assert.equal(calculatePriceChangePct(94_600, 100_000), -5.4);
  assert.equal(calculatePriceChangePct(105_000, 100_000), 5);
});

test("uses the nearest same-unit historical sample only within tolerance", () => {
  const target = 1_000_000;
  assert.deepEqual(select24HourReference([
    { timestamp: target - 2_000, priceUsd: 99_900 },
    { timestamp: target + 300, priceUsd: 100_100 },
  ], target, 1_000), { timestamp: target + 300, priceUsd: 100_100 });
  assert.equal(select24HourReference([{ timestamp: target - 2_000, priceUsd: 99_900 }], target, 1_000), null);
});

test("triggers once at -5% and rearms only after recovering above -4%", () => {
  assert.equal(shouldTriggerPriceShield(-3, 5, true), false);
  assert.equal(shouldTriggerPriceShield(-5, 5, true), true);
  assert.equal(shouldTriggerPriceShield(-4.99, 5, true), false);
  assert.equal(shouldTriggerPriceShield(-7, 5, false), false);
  assert.equal(shouldRearmPriceShield(-4, 4), false);
  assert.equal(shouldRearmPriceShield(-3.99, 4), true);
});

test("rejects invalid prices instead of returning a misleading percentage", () => {
  assert.throws(() => calculatePriceChangePct(100, 0), /positive finite/);
  assert.throws(() => calculatePriceChangePct(Number.NaN, 100), /positive finite/);
});

test("keeps a cached price visible while marking it stale after connectivity fails", () => {
  const now = Date.parse("2026-12-02T12:00:00.000Z");
  assert.equal(isBtcPriceStale("2026-12-02T11:59:00.000Z", now), false);
  assert.equal(isBtcPriceStale("2026-12-02T11:57:59.000Z", now), true);
  assert.equal(isBtcPriceStale(null, now), true);
  assert.equal(isBtcPriceStale("invalid", now), true);
});
