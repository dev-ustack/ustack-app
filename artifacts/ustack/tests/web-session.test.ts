import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AWAY_TIMEOUT_MS, SESSION_KEYS, clearStoredSession, getAuthGateDecision, getAuthRouteRedirect,
  isAwaySessionExpired, readStoredSession,
} from "../src/lib/web-session.ts";

const NOW = 1_800_000_000_000;
function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

test("away timeout keeps short absences and expires at exactly 15 minutes", () => {
  assert.equal(AWAY_TIMEOUT_MS, 15 * 60 * 1000);
  assert.equal(isAwaySessionExpired(String(NOW), NOW), false);
  assert.equal(isAwaySessionExpired(String(NOW - AWAY_TIMEOUT_MS + 1), NOW), false);
  assert.equal(isAwaySessionExpired(String(NOW - AWAY_TIMEOUT_MS), NOW), true);
  assert.equal(isAwaySessionExpired(String(NOW - AWAY_TIMEOUT_MS - 1), NOW), true);
});

test("missing or invalid timeout metadata cannot silently revive a saved login", () => {
  for (const timestamp of [null, "", "bad", "Infinity", "0", "-10", String(NOW + 1)]) {
    assert.equal(isAwaySessionExpired(timestamp, NOW), true);
  }
});

test("restoration requires both credentials and a fresh timestamp before use", () => {
  const saved = storage();
  assert.deepEqual(readStoredSession(saved, NOW), { status: "missing" });
  saved.setItem(SESSION_KEYS.token, "test-access");
  saved.setItem(SESSION_KEYS.lastSeen, String(NOW));
  assert.deepEqual(readStoredSession(saved, NOW), { status: "missing" });
  saved.setItem(SESSION_KEYS.refresh, "test-refresh");
  assert.deepEqual(readStoredSession(saved, NOW), {
    status: "valid", token: "test-access", refreshToken: "test-refresh",
  });
  saved.setItem(SESSION_KEYS.lastSeen, String(NOW - AWAY_TIMEOUT_MS));
  assert.deepEqual(readStoredSession(saved, NOW), { status: "expired" });
  // Reading an expired session must not reset its reference time.
  assert.equal(saved.getItem(SESSION_KEYS.lastSeen), String(NOW - AWAY_TIMEOUT_MS));
});

test("storage blocked by browser privacy settings fails closed without throwing", () => {
  const blocked = {
    getItem: () => { throw new Error("Storage access denied"); },
    setItem: () => { throw new Error("Storage access denied"); },
    removeItem: () => { throw new Error("Storage access denied"); },
  };
  assert.deepEqual(readStoredSession(blocked, NOW), { status: "missing" });
});

test("logout removes only authentication metadata, not unrelated preferences", () => {
  const saved = storage();
  Object.values(SESSION_KEYS).forEach((key) => saved.setItem(key, "saved"));
  saved.setItem("theme", "dark");
  clearStoredSession(saved);
  Object.values(SESSION_KEYS).forEach((key) => assert.equal(saved.getItem(key), null));
  assert.equal(saved.getItem("theme"), "dark");
});

test("signed-in users cannot render guest pages through Back, refresh, or direct navigation", () => {
  for (const path of ["/", "/auth", "/auth/", "/signup", "/welcome", "/onboarding"]) {
    assert.equal(getAuthRouteRedirect(path, true), "/app");
    assert.equal(getAuthRouteRedirect(path, false), null);
  }
  assert.equal(getAuthRouteRedirect("/app", true), null);
  assert.equal(getAuthRouteRedirect("/app", false), "/auth");
  assert.equal(getAuthRouteRedirect("/app/nested", false), "/auth");
  assert.equal(getAuthRouteRedirect("/missing-page", false), null);
});

test("redirect transitions cannot briefly reveal the previous login or private page", () => {
  assert.deepEqual(getAuthGateDecision("/auth", "/auth", true), { redirect: "/app", hold: false });
  assert.deepEqual(getAuthGateDecision("/app", "/auth", true), { redirect: null, hold: true });
  assert.deepEqual(getAuthGateDecision("/app", "/signup", true), { redirect: null, hold: true });
  assert.deepEqual(getAuthGateDecision("/app", "/app", true), { redirect: null, hold: false });
  assert.deepEqual(getAuthGateDecision("/auth", "/app", false), { redirect: null, hold: true });
  assert.deepEqual(getAuthGateDecision("/auth", "/auth", false), { redirect: null, hold: false });
});
