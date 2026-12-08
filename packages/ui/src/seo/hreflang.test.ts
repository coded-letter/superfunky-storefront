import assert from "node:assert/strict";
import test from "node:test";
import { absoluteHreflangUrl } from "./hreflang.ts";

test("hreflang URLs are fully qualified against the storefront origin", () => {
  assert.equal(absoluteHreflangUrl("/en/", "https://shop.example"), "https://shop.example/en/");
  assert.equal(absoluteHreflangUrl("/pl/o-nas/?a=1", "https://shop.example/page"), "https://shop.example/pl/o-nas/?a=1");
  assert.equal(absoluteHreflangUrl("https://other.example/en/", "https://shop.example"), "https://other.example/en/");
});

test("unresolvable or non-HTTP hreflang URLs are omitted", () => {
  assert.equal(absoluteHreflangUrl("/en/"), undefined);
  assert.equal(absoluteHreflangUrl("javascript:alert(1)", "https://shop.example"), undefined);
  assert.equal(absoluteHreflangUrl("http://[invalid", "https://shop.example"), undefined);
});
