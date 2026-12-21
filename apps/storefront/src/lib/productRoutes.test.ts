import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { productRouteIdentifier } from "./productRoutes.ts";
import { resolveTaxonomyArchiveIdentifier } from "./taxonomyRoutes.ts";
import { seedStorefrontHydration, useIncrementalData } from "../../../../packages/sdk/src/incrementalData.ts";

test("product build and runtime identities agree on slugs and canonical paths", () => {
  const cases = [
    ["/shop/coffee", "coffee"],
    ["/shop/caf%C3%A9/", "café"],
    ["/shop/a%2520b/", "a%20b"],
    ["/sklep/coffee", "/sklep/coffee/"],
    ["/en/produkt/coffee/", "/en/produkt/coffee/"],
    ["/product/parent/child", "/product/parent/child/"],
  ];
  for (const [path, expected] of cases) assert.equal(productRouteIdentifier(path), expected);
});

test("generated product and archive seeds match runtime keys and begin in live-refresh state", async () => {
  const dom = new JSDOM("", { url: "https://storefront.test/" });
  Object.assign(globalThis, { document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage });
  const React = await import("react");
  const { renderToString } = await import("react-dom/server");
  const productKey = `product:${productRouteIdentifier("/shop/caf%C3%A9/")}`;
  const identity = resolveTaxonomyArchiveIdentifier("/shop/category/caf%C3%A9/");
  const archiveKey = `product-category:v3:${identity.idType}:${identity.identifier}:en`;
  const brandIdentity = resolveTaxonomyArchiveIdentifier("/product-brand/acme/");
  const brandKey = `product-brand:v3:${brandIdentity.idType}:${brandIdentity.identifier}:en`;
  assert.ok(seedStorefrontHydration({
    schemaVersion: 1, shellVersion: "test", contentRevision: 0,
    generatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [productKey, archiveKey, brandKey].map((cacheKey) => ({
      cacheKey, value: "saved-content", dependencies: ["route:/shop"],
    })),
  }));
  for (const key of [productKey, archiveKey, brandKey]) {
    function Probe() {
      const state = useIncrementalData(key, async () => "live", true, { refreshSeedImmediately: true });
      return React.createElement("span", null, `${state.data}:${state.isRevalidating}`);
    }
    assert.match(renderToString(React.createElement(Probe)), /saved-content:true/);
  }
  dom.window.close();
});
