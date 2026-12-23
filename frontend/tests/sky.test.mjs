import assert from "node:assert/strict";
import test from "node:test";
import { skyPhase, sunTimes } from "../src/utils/sky.ts";

function inZone(zone, run) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try {
    run();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

test("the sky follows the season", () => {
  inZone("America/New_York", () => {
    assert.equal(skyPhase(new Date(2026, 11, 22, 7, 30)), "dawn");
    assert.equal(skyPhase(new Date(2026, 11, 22, 12)), "day");
    assert.equal(skyPhase(new Date(2026, 11, 22, 16, 30)), "dusk");
    assert.equal(skyPhase(new Date(2026, 11, 22, 19, 38)), "night");
    assert.equal(skyPhase(new Date(2026, 5, 21, 19)), "day");
    assert.equal(skyPhase(new Date(2026, 5, 21, 20, 30)), "dusk");
  });
});

test("southern daylight saving zones get long December days", () => {
  inZone("Australia/Sydney", () => {
    const december = sunTimes(new Date(2026, 11, 22));
    const june = sunTimes(new Date(2026, 5, 21));
    assert.ok(december.sunset - december.sunrise > 14);
    assert.ok(june.sunset - june.sunrise < 10);
  });
});
