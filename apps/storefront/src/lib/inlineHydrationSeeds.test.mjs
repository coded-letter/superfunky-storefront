import assert from "node:assert/strict";
import test from "node:test";
import { splitInlineHydrationSeeds } from "./inlineHydrationSeeds.mjs";

test("inlines small payloads and keeps oversized ones external", () => {
  const payloads = new Map([
    ["/assets/a.json", JSON.stringify({ a: 1 })],
    ["/assets/b.json", JSON.stringify({ b: "x".repeat(50) })],
  ]);
  const { inlineSeeds, remainingUrls } = splitInlineHydrationSeeds(
    ["/assets/a.json", "/assets/b.json", "/assets/missing.json"],
    payloads,
    20,
  );
  assert.deepEqual(inlineSeeds, [{ a: 1 }]);
  assert.deepEqual(remainingUrls, ["/assets/b.json", "/assets/missing.json"]);
});
