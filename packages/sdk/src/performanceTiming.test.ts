import assert from "node:assert/strict";
import test from "node:test";
import { recordTiming, timingStart } from "./performanceTiming.ts";

test("timings are disabled outside browsers", () => {
  assert.equal(timingStart(), null);
  assert.doesNotThrow(() => recordTiming("storefront:test", null));
});

test("timings keep only the latest anonymous measurement", () => {
  Object.assign(globalThis, { window: {} });
  try {
    const start = timingStart();
    assert.notEqual(start, null);
    recordTiming("storefront:test", start);
    recordTiming("storefront:test", start);
    assert.equal(performance.getEntriesByName("storefront:test", "measure").length, 1);
    performance.clearMeasures("storefront:test");
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});
