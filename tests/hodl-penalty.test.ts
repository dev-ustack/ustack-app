import assert from "node:assert/strict";
import test from "node:test";
import {
  HODL_COMMITMENT_MONTHS,
  addHodlCommitmentMonths,
  calculateHodlProgress,
  calculateHodlTapOut,
  formatHodlPenaltyPct,
} from "../src/lib/hodl-penalty.ts";

const START = "2026-01-01T00:00:00.000Z";
const MATURITY = "2027-01-01T00:00:00.000Z";
const HALF = "2026-07-02T00:00:00.000Z";
const HALF_EXACT = "2026-07-02T12:00:00.000Z";

function closeTo(actual: number, expected: number, tolerance = 1e-10) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`,
  );
}

test("HODL progress is exact and clamped to the commitment window", () => {
  assert.equal(calculateHodlProgress(START, MATURITY, "2025-12-01T00:00:00.000Z"), 0);
  closeTo(calculateHodlProgress(START, MATURITY, HALF), 182 / 365);
  assert.equal(calculateHodlProgress(START, MATURITY, "2027-02-01T00:00:00.000Z"), 1);
  assert.equal(calculateHodlProgress(START, null, HALF), 1);
});

test("HODL penalty follows 50% × (1 - progress)^1.5", () => {
  const checkpoints = [
    { progress: 0, now: START, expectedPct: 50 },
    { progress: 0.25, now: "2026-04-02T06:00:00.000Z", expectedPct: 32.47595264191645 },
    { progress: 0.5, now: HALF_EXACT, expectedPct: 17.67766952966369 },
    { progress: 0.75, now: "2026-10-01T18:00:00.000Z", expectedPct: 6.25 },
    { progress: 1, now: MATURITY, expectedPct: 0 },
  ];

  for (const checkpoint of checkpoints) {
    const result = calculateHodlTapOut(100_000, START, MATURITY, checkpoint.now);
    closeTo(result.progress, checkpoint.progress, 0.003);
    closeTo(result.penaltyPct, checkpoint.expectedPct);
    assert.equal(result.netSats + result.penaltySats, 100_000);
  }
});

test("penalties round up to whole sats without creating a negative net", () => {
  const oneSat = calculateHodlTapOut(1, START, MATURITY, START);
  assert.equal(oneSat.penaltySats, 1);
  assert.equal(oneSat.netSats, 0);

  const tinyPenalty = calculateHodlTapOut(
    100,
    START,
    MATURITY,
    "2026-12-31T23:59:59.000Z",
  );
  assert.equal(tinyPenalty.penaltySats, 1);
  assert.equal(tinyPenalty.netSats, 99);
  assert.ok(tinyPenalty.netSats >= 0);

  const matured = calculateHodlTapOut(100, START, MATURITY, MATURITY);
  assert.equal(matured.penaltySats, 0);
  assert.equal(matured.netSats, 100);
});

test("invalid tap-out amounts are rejected", () => {
  for (const amount of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => calculateHodlTapOut(amount, START, MATURITY, HALF),
      /positive whole number of sats/,
    );
  }
});

test("commitment dates use the five supported periods", () => {
  assert.deepEqual([...HODL_COMMITMENT_MONTHS], [3, 6, 12, 18, 24]);
  assert.equal(
    addHodlCommitmentMonths(new Date("2026-01-31T00:00:00.000Z"), 3).toISOString(),
    "2026-05-01T00:00:00.000Z",
  );
});

test("penalty percentage formatting stays readable at boundaries", () => {
  assert.equal(formatHodlPenaltyPct(0), "0%");
  assert.equal(formatHodlPenaltyPct(50), "50%");
  assert.equal(formatHodlPenaltyPct(17.67766952966369), "17.68%");
  assert.equal(formatHodlPenaltyPct(6.25), "6.25%");
});

test("mobile HODL calculation mirrors the shared formula", async () => {
  const originalNow = Date.now;
  Date.now = () => new Date(HALF).getTime();

  try {
    const mobile = await import("../mobile/lib/hodlPenalty.ts");
    const web = calculateHodlTapOut(12_345, START, MATURITY, HALF);
    const mobileResult = mobile.calculateHodlTapOut(12_345, START, MATURITY);

    closeTo(mobileResult.progress, web.progress);
    closeTo(mobileResult.penaltyPct, web.penaltyPct);
    assert.equal(mobileResult.penaltySats, web.penaltySats);
    assert.equal(mobileResult.netSats, web.netSats);
  } finally {
    Date.now = originalNow;
  }
});