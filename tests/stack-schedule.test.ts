import assert from "node:assert/strict";
import test from "node:test";
import {
  getNextStackContributionDate,
  getStackLocalDate,
  isStackScheduleDue,
} from "../src/lib/stack-schedule.ts";

test("daily reminders become due at 9:00 in the Lusaka timezone", () => {
  assert.equal(getStackLocalDate(new Date("2026-11-27T07:00:00Z")), "2026-11-27");
  assert.equal(isStackScheduleDue(new Date("2026-11-27T06:59:00Z"), "daily", null), false);
  assert.equal(isStackScheduleDue(new Date("2026-11-27T07:00:00Z"), "daily", null), true);
  assert.equal(getNextStackContributionDate(new Date("2026-11-27T06:59:00Z"), "daily", null), "2026-11-27");
  assert.equal(getNextStackContributionDate(new Date("2026-11-27T07:00:00Z"), "daily", null), "2026-11-28");
});

test("weekly reminders match the selected weekday and roll forward after 9:00", () => {
  const fridayAtEightLusaka = new Date("2026-11-27T06:00:00Z");
  const fridayAtNineLusaka = new Date("2026-11-27T07:00:00Z");

  assert.equal(isStackScheduleDue(fridayAtEightLusaka, "weekly", 5), false);
  assert.equal(isStackScheduleDue(fridayAtNineLusaka, "weekly", 5), true);
  assert.equal(isStackScheduleDue(fridayAtNineLusaka, "weekly", 4), false);
  assert.equal(getNextStackContributionDate(fridayAtEightLusaka, "weekly", 5), "2026-11-27");
  assert.equal(getNextStackContributionDate(fridayAtNineLusaka, "weekly", 5), "2026-12-04");
});

test("monthly day 31 adjusts to each month's final day", () => {
  const novemberEnd = new Date("2026-11-30T07:00:00Z");
  const februaryLeapDay = new Date("2028-02-29T07:00:00Z");

  assert.equal(isStackScheduleDue(novemberEnd, "monthly", 31), true);
  assert.equal(getNextStackContributionDate(novemberEnd, "monthly", 31), "2026-12-31");
  assert.equal(isStackScheduleDue(februaryLeapDay, "monthly", 31), true);
});

test("monthly reminders wait until their selected date and local reminder time", () => {
  assert.equal(isStackScheduleDue(new Date("2026-11-26T07:00:00Z"), "monthly", 27), false);
  assert.equal(isStackScheduleDue(new Date("2026-11-27T06:59:00Z"), "monthly", 27), false);
  assert.equal(isStackScheduleDue(new Date("2026-11-27T07:00:00Z"), "monthly", 27), true);
  assert.equal(getNextStackContributionDate(new Date("2026-11-27T07:00:00Z"), "monthly", 27), "2026-12-27");
});
