import assert from "node:assert/strict";
import test from "node:test";
import { runWithConcurrency } from "./concurrency.mjs";

test("processes every item without exceeding the limit", async () => {
  let active = 0;
  let peak = 0;
  const seen = [];
  await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((done) => setTimeout(done, 5));
    seen.push(item);
    active -= 1;
  });
  assert.equal(seen.length, 7);
  assert.ok(peak <= 3);
});

test("rejects and stops scheduling after a failure", async () => {
  const seen = [];
  await assert.rejects(runWithConcurrency([1, 2, 3, 4, 5], 1, async (item) => {
    seen.push(item);
    if (item === 2) throw new Error("boom");
  }), /boom/);
  assert.deepEqual(seen, [1, 2]);
});
