import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PENDING_LOGIN_KEY, LOGIN_CODE_LIFETIME_MS,
  clearPendingLogin, readPendingLogin, savePendingLogin,
} from "../src/lib/pending-login.ts";

const NOW = 1_800_000_000_000;
function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

test("pending login survives an email app switch and a tab reload", () => {
  const saved = storage();
  savePendingLogin(saved, " demo@example.com ", NOW);
  assert.deepEqual(readPendingLogin(saved, NOW + 60_000), { email: "demo@example.com" });
  assert.deepEqual(readPendingLogin(saved, NOW + 240_000), { email: "demo@example.com" });
  assert.deepEqual(JSON.parse(saved.getItem(PENDING_LOGIN_KEY)!), {
    email: "demo@example.com", requestedAt: NOW,
  }); // Neither OTP digits nor login tokens are stored.
});

test("reading cannot extend the server's five-minute code validity", () => {
  const saved = storage();
  savePendingLogin(saved, "demo@example.com", NOW);
  readPendingLogin(saved, NOW + 1000);
  assert.equal(readPendingLogin(saved, NOW + LOGIN_CODE_LIFETIME_MS), null);
  assert.equal(saved.getItem(PENDING_LOGIN_KEY), null);
});

test("resending replaces the previous recovery destination and timestamp", () => {
  const saved = storage();
  savePendingLogin(saved, "old@example.com", NOW - 1000);
  savePendingLogin(saved, "new@example.com", NOW);
  assert.deepEqual(readPendingLogin(saved, NOW), { email: "new@example.com" });
});

test("changing email or signing in removes recovery metadata only", () => {
  const saved = storage();
  saved.setItem("theme", "dark");
  savePendingLogin(saved, "demo@example.com", NOW);
  clearPendingLogin(saved);
  assert.equal(readPendingLogin(saved, NOW), null);
  assert.equal(saved.getItem("theme"), "dark");
});

test("corrupt and future-dated metadata is discarded", () => {
  for (const raw of ["bad", "null", "{}", '{"email":7}', JSON.stringify({
    email: "demo@example.com", requestedAt: NOW + 1,
  }), JSON.stringify({ email: "demo@example.com", requestedAt: "1800000000000" })]) {
    const saved = storage();
    saved.setItem(PENDING_LOGIN_KEY, raw);
    assert.equal(readPendingLogin(saved, NOW), null);
    assert.equal(saved.getItem(PENDING_LOGIN_KEY), null);
  }
});

test("blocked browser storage never breaks signing in", () => {
  const blocked = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  assert.doesNotThrow(() => savePendingLogin(blocked, "demo@example.com", NOW));
  assert.equal(readPendingLogin(blocked, NOW), null);
  assert.doesNotThrow(() => clearPendingLogin(blocked));
});
