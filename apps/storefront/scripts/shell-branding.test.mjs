import assert from "node:assert/strict";
import test from "node:test";
import { brandFallbackShell } from "./shell-branding.mjs";

test("fallback shell uses escaped backend branding without inventing route metadata", () => {
  const html = '<head><title>FunkyCommerce</title><meta name="description" content="default" /><meta name="apple-mobile-web-app-title" content="FunkyCommerce" /></head>';
  const escape = (text) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const output = brandFallbackShell(html, 'Snack & "Go"', "Food <fresh", escape);
  assert.match(output, /<title>Snack &amp; &quot;Go&quot;<\/title>/);
  assert.match(output, /content="Food &lt;fresh"/);
  assert.match(output, /name="apple-mobile-web-app-title" content="Snack &amp; &quot;Go&quot;"/);
  assert.doesNotMatch(output, /canonical|application\/ld\+json/);
});
