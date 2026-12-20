import assert from "node:assert/strict";
import test from "node:test";
import { optionalSvgDimensions, shouldRetryIsolatedRoutes } from "./prerender-resilience.mjs";

test("isolated route discovery retries server errors and timeouts, not client or schema errors", () => {
  assert.equal(shouldRetryIsolatedRoutes(Object.assign(new Error("timeout"), { name: "TimeoutError" })), true);
  assert.equal(shouldRetryIsolatedRoutes(Object.assign(new Error("abort"), { name: "AbortError" })), true);
  assert.equal(shouldRetryIsolatedRoutes(Object.assign(new Error("unavailable"), { name: "GraphqlHttpError", status: 503 })), true);
  assert.equal(shouldRetryIsolatedRoutes(Object.assign(new Error("bad request"), { name: "GraphqlHttpError", status: 400 })), false);
  assert.equal(shouldRetryIsolatedRoutes(new Error("invalid schema")), false);
});

test("optional SVG dimensions preserve content and report failures", async () => {
  const warnings = [];
  assert.deepEqual(await optionalSvgDimensions(async () => ({ width: 20, height: 10 }), "/icon.svg", (message) => warnings.push(message)), { width: 20, height: 10 });
  assert.equal(await optionalSvgDimensions(async () => { throw new Error("timed out"); }, "/icon.svg", (message) => warnings.push(message)), null);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /icon\.svg.*timed out/);
});
