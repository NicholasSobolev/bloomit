import assert from "node:assert/strict";
import test from "node:test";
import { contributionLevel, dateBefore, nextStreakMilestone, summarizeActivity } from "../src/utils/activity.ts";

test("a check-in bridges contribution days and never doubles a day", () => {
  const today = "2026-04-01";
  const commits = [today, "2026-03-30"];
  const result = summarizeActivity(today, commits, { [today]: "", "2026-03-31": "Loops" });
  assert.equal(result.activeDays, 3);
  assert.equal(result.activeDaysThisMonth, 1);
  assert.equal(result.streak, 3);
  assert.equal(summarizeActivity(today, commits, {}).streak, 1);
});

test("a 30-day streak through yesterday includes the boundary contribution only once", () => {
  const today = "2026-03-31";
  const notes = Object.fromEntries(Array.from({ length: 29 }, (_, i) => [dateBefore(today, i + 1), ""]));
  const result = summarizeActivity(today, [dateBefore(today, 30)], notes);
  assert.equal(result.streak, 30);
  assert.equal(result.maxStreak, 30);
  assert.equal(result.activeDays, 29);
  assert.equal(result.activeDaysThisMonth, 30);
});

test("a broken streak keeps the longest run in the window", () => {
  const result = summarizeActivity("2026-04-01", ["2026-03-28", "2026-03-29"], {});
  assert.equal(result.streak, 0);
  assert.equal(result.maxStreak, 2);
});

test("milestones advance at each target beyond the tree window", () => {
  assert.equal(nextStreakMilestone(0), 1);
  assert.equal(nextStreakMilestone(6), 7);
  assert.equal(nextStreakMilestone(7), 14);
  assert.equal(nextStreakMilestone(29), 30);
  assert.equal(nextStreakMilestone(91), 100);
});

test("a long streak survives an open day without expanding tree stats", () => {
  const today = "2026-12-20";
  const days = Array.from({ length: 91 }, (_, i) => dateBefore(today, i + 1));
  const result = summarizeActivity(today, days, {});
  assert.equal(result.streak, 91);
  assert.equal(result.maxStreak, 91);
  assert.equal(result.activeDays, 29);
});

test("a shorter current streak does not replace the best streak", () => {
  const result = summarizeActivity("2026-04-10", ["2026-04-01", "2026-04-02", "2026-04-03", "2026-04-09", "2026-04-10"], {});
  assert.equal(result.streak, 2);
  assert.equal(result.maxStreak, 3);
});

test("milestones continue yearly after the first year", () => {
  assert.equal(nextStreakMilestone(364), 365);
  assert.equal(nextStreakMilestone(365), 730);
});

test("busier days get stronger shades", () => {
  assert.deepEqual([0, 1, 3, 4, 9, 10, 19, 20, 29].map(contributionLevel), [1, 1, 1, 2, 2, 3, 3, 4, 4]);
});
