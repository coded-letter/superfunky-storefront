import assert from "node:assert/strict";
import test from "node:test";
import {
  commerceTaxonomyForPath,
  normalizeTaxonomyUri,
  postTaxonomyArchiveCacheKey,
  resolvePostTaxonomyArchiveIdentifier,
  resolveTaxonomyArchiveIdentifier,
  taxonomyEmptyMessage,
  taxonomyNotFoundMessage,
} from "./taxonomyRoutes.ts";
import { seedStorefrontHydration, useIncrementalData } from "../../../../packages/sdk/src/incrementalData.ts";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";

test("brand archive prefetch recognizes canonical, localized and nested routes without treating the directory as an archive", () => {
  for (const path of ["/brand/acme/", "/pl/brand/parent/child/", "/product-brand/acme/", "/product-brand/parent/child/", "/pl/product-brand/acme/", "/shop/brand/acme/"]) {
    assert.equal(commerceTaxonomyForPath(path, ["en", "pl"]), "brand", path);
  }
  assert.equal(commerceTaxonomyForPath("/product-brand/", ["en", "pl"]), null);
  assert.equal(commerceTaxonomyForPath("/pl/product-brand/", ["en", "pl"]), null);
  assert.equal(commerceTaxonomyForPath("/product-category/acme/", ["en", "pl"]), "category");
  assert.equal(commerceTaxonomyForPath("/product-tag/acme/", ["en", "pl"]), "tag");
  const routes = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(routes, /path="\/product-brand\/\*" element=\{<ProductBrandMockupPage \/>\}/);
  assert.match(routes, /path="\/:language\/product-brand\/\*" element=\{<ProductBrandMockupPage \/>\}/);
  assert.match(routes, /path="\/:language\/brand\/\*" element=\{<ProductBrandMockupPage \/>\}/);
  assert.match(routes, /path="\/product-brand" element=\{<ProductBrandDirectoryPage \/>\}/);
});

test("canonical brand routes retain their full URI for build, prefetch and runtime identity", () => {
  for (const path of ["/brand/acme/", "/pl/brand/parent/child/", "/product-brand/acme/", "/pl/product-brand/parent/child/"]) {
    assert.deepEqual(resolveTaxonomyArchiveIdentifier(path), { idType: "URI", identifier: path });
  }
});

test("post taxonomy identities match the actual direct and generic routes", () => {
  const cases = [
    ["/blog/category/caf%C3%A9", "category", "SLUG", "café"],
    ["/blog/tag/news/", "tag", "SLUG", "news"],
    ["/category/news", "category", "URI", "/category/news/"],
    ["/en/category/news/", "category", "URI", "/en/category/news/"],
    ["/en/blog/category/news", "category", "URI", "/en/blog/category/news/"],
    ["/c/parent/child", "category", "URI", "/c/parent/child/"],
    ["/blog/tag/a%2520b/", "tag", "SLUG", "a%20b"],
  ] as const;
  for (const [path, taxonomy, idType, identifier] of cases) {
    const identity = resolvePostTaxonomyArchiveIdentifier(path, taxonomy);
    assert.deepEqual(identity, { idType, identifier });
    assert.equal(postTaxonomyArchiveCacheKey(taxonomy, identity, "en"), `post-${taxonomy}-archive:${idType}:${identifier}:en`);
  }
});

test("generated post taxonomy seeds are consumed by the runtime route without a fetch", async () => {
  const dom = new JSDOM('<html data-storefront-ready="true"><body><div id="root"></div></body></html>', {
    url: "https://storefront.test/",
  });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  dom.window.requestIdleCallback = (callback: IdleRequestCallback) => {
    callback({ didTimeout: false, timeRemaining: () => 50 });
    return 1;
  };
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.querySelector("#root")!);
  let requests = 0;
  for (const path of ["/blog/category/caf%C3%A9/", "/en/category/news/", "/c/parent/child/"]) {
    const generatedKey = postTaxonomyArchiveCacheKey("category", resolvePostTaxonomyArchiveIdentifier(path.replace(/\/$/, ""), "category"), "en");
    const runtimeKey = postTaxonomyArchiveCacheKey("category", resolvePostTaxonomyArchiveIdentifier(path, "category"), "en");
    assert.ok(seedStorefrontHydration({
      schemaVersion: 1, shellVersion: "test", contentRevision: 0,
      generatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
      entries: [
        { cacheKey: generatedKey, value: path, dependencies: [`route:${path.replace(/\/$/, "")}`] },
        { cacheKey: `content-node:v3:${path}`, value: { type: "Category" }, dependencies: [`route:${path.replace(/\/$/, "")}`] },
      ],
    }));
    function Probe() {
      const { data } = useIncrementalData(runtimeKey, async () => { requests += 1; return "network"; });
      const { data: node } = useIncrementalData(`content-node:v3:${path}`, async () => {
        requests += 1;
        return { type: "network" };
      });
      return React.createElement("span", null, `${data}:${node?.type}`);
    }
    await React.act(async () => { root.render(React.createElement(Probe)); await Promise.resolve(); });
    assert.equal(document.querySelector("span")?.textContent, `${path}:Category`);
  }
  assert.equal(requests, 0);
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("uses canonical custom category and tag URIs rather than assumed prefixes", () => {
  assert.deepEqual(resolveTaxonomyArchiveIdentifier("/pro-category/plugins/"), {
    identifier: "/pro-category/plugins/",
    idType: "URI",
  });
  assert.deepEqual(resolveTaxonomyArchiveIdentifier("/pro-tag/summer-sale"), {
    identifier: "/pro-tag/summer-sale/",
    idType: "URI",
  });
});

test("normalizes trailing slashes and percent-encoded taxonomy paths", () => {
  assert.equal(normalizeTaxonomyUri("/pro-category/caf%C3%A9"), "/pro-category/caf%C3%A9/");
  assert.equal(normalizeTaxonomyUri("/pro-category/a%2Fb/"), "/pro-category/a%2Fb/");
  assert.deepEqual(resolveTaxonomyArchiveIdentifier("/shop/category/caf%C3%A9", "caf%C3%A9"), {
    identifier: "café",
    idType: "SLUG",
  });
});

test("preserves nested canonical category paths", () => {
  assert.deepEqual(resolveTaxonomyArchiveIdentifier("/pro-category/software/extensions/"), {
    identifier: "/pro-category/software/extensions/",
    idType: "URI",
  });
});

test("build, prefetch and runtime use the same direct-route slug identities", () => {
  for (const path of ["/shop/category/caf%C3%A9/", "/shop/tag/caf%C3%A9/", "/shop/brand/caf%C3%A9/", "/en/brand/caf%C3%A9/"]) {
    assert.deepEqual(resolveTaxonomyArchiveIdentifier(path), resolveTaxonomyArchiveIdentifier(path, "café"));
    assert.deepEqual(resolveTaxonomyArchiveIdentifier(path), { identifier: "café", idType: "SLUG" });
  }
  assert.deepEqual(resolveTaxonomyArchiveIdentifier("/en/product-category/café/"), {
    identifier: "/en/product-category/caf%C3%A9/", idType: "URI",
  });
});

test("public taxonomy status copy is neutral", () => {
  const copy = [
    taxonomyNotFoundMessage("category"),
    taxonomyNotFoundMessage("tag"),
    taxonomyEmptyMessage("category"),
    taxonomyEmptyMessage("tag"),
  ].join(" ");
  assert.match(copy, /No products found/);
  assert.doesNotMatch(copy, /WordPress|WooCommerce|GraphQL|\bCMS\b|\bWP\b/i);
});
