import assert from "node:assert/strict";
import test from "node:test";
import { dateBefore, summarizeActivity } from "../src/utils/activity.ts";

test("a check-in bridges commit days and never doubles a day", () => {
  const today = "2026-04-01";
  const commits = [today, "2026-03-30"];
  const result = summarizeActivity(today, commits, { [today]: "", "2026-03-31": "Loops" });
  assert.equal(result.activeDays, 3);
  assert.equal(result.activeDaysThisMonth, 1);
  assert.equal(result.streak, 3);
  assert.equal(summarizeActivity(today, commits, {}).streak, 1);
});

test("a 30-day streak through yesterday includes the boundary commit only once", () => {
  const today = "2026-03-31";
  const notes = Object.fromEntries(Array.from({ length: 29 }, (_, i) => [dateBefore(today, i + 1), ""]));
  const result = summarizeActivity(today, [], notes, true);
  assert.equal(result.streak, 30);
  assert.equal(result.activeDays, 29);
  assert.equal(result.activeDaysThisMonth, 30);
});
