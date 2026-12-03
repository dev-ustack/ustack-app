import assert from "node:assert/strict";
import { test } from "node:test";
import { updateOtpInput } from "../src/lib/otp-input.ts";

test("OTP input advances one digit at a time", () => {
  assert.deepEqual(updateOtpInput(["", "", "", "", "", ""], 0, "4"), {
    values: ["4", "", "", "", "", ""],
    focusIndex: 1,
  });
});

test("mobile one-time-code autofill fills all six digits", () => {
  assert.deepEqual(updateOtpInput(["", "", "", "", "", ""], 0, "482901"), {
    values: ["4", "8", "2", "9", "0", "1"],
    focusIndex: 5,
  });
});

test("pasted codes discard non-digits and never exceed the code length", () => {
  assert.deepEqual(updateOtpInput(["", "", "", "", "", ""], 0, "48-29 01 7"), {
    values: ["4", "8", "2", "9", "0", "1"],
    focusIndex: 5,
  });
});
