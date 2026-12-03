import assert from "node:assert/strict";
import { test } from "node:test";
import { getFriendlyError } from "../src/lib/friendly-errors.ts";

test("PIN errors show the server's actual remaining attempts with natural plurals", () => {
  assert.deepEqual(getFriendlyError("Incorrect PIN. 4 attempt(s) left."), {
    title: "Incorrect PIN",
    description: "You have 4 attempts remaining. Check your PIN and try again.",
  });
  assert.match(getFriendlyError("Wrong PIN. 1 more try left").description, /1 attempt remaining/);
  assert.doesNotMatch(getFriendlyError("Incorrect PIN").description, /\d/);
  assert.match(getFriendlyError("Incorrect PIN. 0 attempts left.").description, /No attempts remain/);
});

test("lockouts and mismatched PINs have distinct helpful messages", () => {
  assert.match(getFriendlyError("Account locked. Try again in 1 minute(s).").description, /in 1 minute\./);
  assert.match(getFriendlyError("Too many incorrect attempts. Locked for 30 minutes.").description, /30 minutes/);
  assert.equal(getFriendlyError("PINs don't match — try again").title, "PINs don’t match");
  assert.notEqual(getFriendlyError("This Vault is locked until its commitment ends").title, "PIN entry temporarily locked");
  assert.equal(getFriendlyError("This Vault is locked until its commitment ends").description, "This Vault is locked until its commitment ends");
});

test("common failures use readable copy without claiming financial success or failure", () => {
  assert.equal(getFriendlyError("Invalid or expired code").title, "Check your verification code");
  assert.equal(getFriendlyError("Unauthorized").title, "Please sign in again");
  assert.equal(getFriendlyError("Failed to fetch").title, "Connection problem");
  assert.match(getFriendlyError("Failed to fetch").description, /check its status/i);
  assert.equal(getFriendlyError("Insufficient balance").title, "Not enough available balance");
  assert.equal(getFriendlyError("value too long for type character varying(10)").title, "Some details are too long");
});

test("database, provider and structured validation errors never leak raw diagnostics", () => {
  for (const message of [
    "column internal_name does not exist",
    "Lipila status request failed (502)",
    '[{"code":"invalid_type","path":["privateField"]}]',
    "<script>provider details</script>",
  ]) {
    const copy = getFriendlyError(message);
    assert.notEqual(copy.description, message);
  }
  assert.equal(getFriendlyError("Please name your vault").description, "Please name your vault");
});
