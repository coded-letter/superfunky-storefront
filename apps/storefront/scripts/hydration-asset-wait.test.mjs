import assert from "node:assert/strict";
import test from "node:test";
import { waitForHydrationAssets } from "../src/lib/hydrationAssetWait.mjs";

test("uses hydration assets that arrive before the startup deadline", async () => {
  assert.deepEqual(await waitForHydrationAssets(Promise.resolve([{ id: 1 }]), 100), [{ id: 1 }]);
});

test("continues without slow assets and ignores their eventual result", async () => {
  let finish;
  const request = new Promise((resolve) => { finish = resolve; });
  const result = await waitForHydrationAssets(request, 5);
  assert.deepEqual(result, []);
  finish([{ id: 1 }]);
  assert.deepEqual(result, []);
});

test("propagates unexpected failures before the startup deadline", async () => {
  await assert.rejects(waitForHydrationAssets(Promise.reject(new Error("broken")), 100), /broken/);
});
