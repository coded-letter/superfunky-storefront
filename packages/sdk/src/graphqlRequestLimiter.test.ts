import assert from "node:assert/strict";
import test from "node:test";
import { createGraphqlRequestLimiter } from "./graphqlRequestLimiter.ts";

test("interactive requests bypass queued background work without exceeding the limit", async () => {
  const limiter = createGraphqlRequestLimiter(2);
  await Promise.all([limiter.acquire(), limiter.acquire()]);
  const order: string[] = [];
  const normal = limiter.acquire().then(() => { order.push("normal"); });
  const interactive = limiter.acquire("interactive").then(() => { order.push("interactive"); });
  assert.deepEqual(order, []);
  limiter.release();
  await interactive;
  assert.deepEqual(order, ["interactive"]);
  limiter.release();
  await normal;
  assert.deepEqual(order, ["interactive", "normal"]);
  limiter.release();
  limiter.release();
});

test("background work is not starved by a sustained interactive queue", async () => {
  const limiter = createGraphqlRequestLimiter(1);
  await limiter.acquire();
  const order: string[] = [];
  const normal = limiter.acquire().then(() => { order.push("normal"); });
  const interactive = Array.from({ length: 4 }, (_, index) =>
    limiter.acquire("interactive").then(() => { order.push(`interactive-${index}`); }),
  );
  for (const request of interactive.slice(0, 3)) {
    limiter.release();
    await request;
  }
  limiter.release();
  await normal;
  limiter.release();
  await interactive[3];
  limiter.release();
  assert.deepEqual(order, ["interactive-0", "interactive-1", "interactive-2", "normal", "interactive-3"]);
});
