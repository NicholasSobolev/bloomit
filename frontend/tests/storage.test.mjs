import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { readCheckIns } from "../src/utils/activity.ts";
import { recordVisit } from "../src/utils/sketchUtils.ts";

function useStorage(storage) {
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
}

let store;
beforeEach(() => {
  store = new Map();
  useStorage({
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  });
});

test("check-ins ignore malformed entries and storage", () => {
  assert.deepEqual(readCheckIns("notes"), {});
  store.set("notes", JSON.stringify({ "2026-04-01": "Loops", "2026-04-02": 5, someday: "Later" }));
  assert.deepEqual(readCheckIns("notes"), { "2026-04-01": "Loops" });
  for (const saved of ["{", "null", "3"]) {
    store.set("notes", saved);
    assert.deepEqual(readCheckIns("notes"), {});
  }
});

test("only dates added since the last visit to the same profile are new", () => {
  assert.deepEqual(recordVisit("fern", ["2026-04-01"]), []);
  assert.deepEqual(recordVisit("fern", ["2026-04-01", "2026-04-02"]), ["2026-04-02"]);
  assert.deepEqual(recordVisit("fern", ["2026-04-01", "2026-04-02"]), []);
  assert.deepEqual(recordVisit("moss", ["2026-04-02"]), []);
});

test("blocked storage never throws", () => {
  const blocked = () => { throw new Error("Blocked"); };
  useStorage({ getItem: blocked, setItem: blocked });
  assert.deepEqual(readCheckIns("notes"), {});
  assert.deepEqual(recordVisit("fern", ["2026-04-01"]), []);
});
