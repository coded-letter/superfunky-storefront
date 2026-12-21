import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { readStaticMerchantOrganization } from "../src/lib/staticMerchantOrganization.mjs";

test("static and artifact organizations survive SEO replacement while navigation is pending", () => {
  const organization = { "@type": "Organization", name: "Shop", hasMerchantReturnPolicy: { "@type": "MerchantReturnPolicy" } };
  for (const data of [organization, [{ "@type": "WebPage" }, organization]]) {
    const dom = new JSDOM(`<head><script data-storefront-seo type="application/ld+json">${JSON.stringify(data)}</script></head>`);
    const saved = readStaticMerchantOrganization(dom.window.document.head);
    dom.window.document.querySelector("script").remove();
    assert.deepEqual(saved, organization);
    dom.window.close();
  }
});

test("ignores unrelated JSON-LD and missing organizations", () => {
  const dom = new JSDOM('<head><script type="application/ld+json">{"@type":"Organization","hasMerchantReturnPolicy":{}}</script></head>');
  assert.equal(readStaticMerchantOrganization(dom.window.document.head), undefined);
  dom.window.close();
});
