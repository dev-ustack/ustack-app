import assert from "node:assert/strict";
import { test } from "node:test";
import { getNextWebAlert } from "../src/lib/web-alerts.ts";
import type { Notif } from "../src/lib/ustack-data.ts";

const notification = (id: string, kind: Notif["kind"], extras: Partial<Notif> = {}): Notif => ({
  id, kind, title: "Your Stack Day", body: "School Fees: 10,000 sats", when: "now", unread: true, ...extras,
});

test("web pop-ups show unread actionable Stack reminders and PriceShield alerts", () => {
  const rows = [
    notification("deposit", "deposit"),
    notification("completed", "stack_reminder", { contributionActionable: false }),
    notification("stack", "stack_reminder", { contributionActionable: true }),
    notification("shield", "price_shield"),
  ];
  assert.equal(getNextWebAlert(rows, [])?.id, "stack");
  assert.equal(getNextWebAlert(rows, ["stack"])?.id, "shield");
  assert.equal(getNextWebAlert(rows, ["stack", "shield"]), undefined);
});

test("read or dismissed alerts do not reappear and dismissal never mutates notification data", () => {
  const rows = [notification("read", "price_shield", { unread: false }), notification("new", "price_shield")];
  const before = structuredClone(rows);
  assert.equal(getNextWebAlert(rows, ["new"]), undefined);
  assert.deepEqual(rows, before);
  assert.equal(getNextWebAlert([], []), undefined);
});
