import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createSeedFailureBudget, isBackendTransportTimeout, optionalSvgDimensions, shouldRetryIsolatedRoutes, shouldSkipOptionalRouteSeed } from "./prerender-resilience.mjs";

test("the production prerender entry point parses", () => {
  const result = spawnSync(process.execPath, ["--check", fileURLToPath(new URL("./prerender.mjs", import.meta.url))], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

test("isolated route discovery retries server errors and timeouts, not client or schema errors", () => {
  assert.equal(shouldRetryIsolatedRoutes(Object.assign(new Error("timeout"), { name: "TimeoutError" })), true);
  assert.equal(shouldRetryIsolatedRoutes(Object.assign(new Error("abort"), { name: "AbortError" })), true);
  assert.equal(shouldRetryIsolatedRoutes(Object.assign(new Error("unavailable"), { name: "GraphqlHttpError", status: 503 })), true);
  assert.equal(shouldRetryIsolatedRoutes(Object.assign(new Error("bad request"), { name: "GraphqlHttpError", status: 400 })), false);
  assert.equal(shouldRetryIsolatedRoutes(new Error("invalid schema")), false);
});

test("recognizes nested transport timeouts without classifying unrelated errors", () => {
  const cause = Object.assign(new Error("connect timeout"), { code: "UND_ERR_CONNECT_TIMEOUT" });
  assert.equal(isBackendTransportTimeout(new Error("fetch failed", { cause })), true);
  assert.equal(isBackendTransportTimeout(new Error("invalid schema")), false);
  const cycle = new Error("unrelated");
  cycle.cause = cycle;
  assert.equal(isBackendTransportTimeout(cycle), false);
});

test("the optional seed budget stops after repeated failures and logs once", () => {
  const warnings = [];
  const budget = createSeedFailureBudget(3, (message) => warnings.push(message));
  budget.failure();
  budget.failure();
  assert.equal(budget.stopped, false);
  budget.failure();
  budget.failure();
  assert.equal(budget.stopped, true);
  assert.equal(warnings.length, 1);
});

test("archive enrichment failures do not suppress product or post seeds", () => {
  assert.equal(shouldSkipOptionalRouteSeed(false, false, true), false);
  assert.equal(shouldSkipOptionalRouteSeed(false, true, true), true);
  assert.equal(shouldSkipOptionalRouteSeed(false, true, false), false);
  assert.equal(shouldSkipOptionalRouteSeed(true, false, false), true);
});

test("optional SVG dimensions preserve content and report failures", async () => {
  const warnings = [];
  assert.deepEqual(await optionalSvgDimensions(async () => ({ width: 20, height: 10 }), "/icon.svg", (message) => warnings.push(message)), { width: 20, height: 10 });
  assert.equal(await optionalSvgDimensions(async () => { throw new Error("timed out"); }, "/icon.svg", (message) => warnings.push(message)), null);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /icon\.svg.*timed out/);
});
