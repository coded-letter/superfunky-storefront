import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./routePrefetch.ts", import.meta.url), "utf8");
const documentWarmupSource = readFileSync(new URL("./storefrontDocumentWarmup.ts", import.meta.url), "utf8");
const contentNodeRouteSource = readFileSync(new URL("../pages/ContentNodeRoute.tsx", import.meta.url), "utf8");
const postArchivePageSource = readFileSync(new URL("../pages/PostTaxonomyArchivePage.tsx", import.meta.url), "utf8");
const prerenderSource = readFileSync(new URL("../../scripts/prerender.mjs", import.meta.url), "utf8");

test("commerce taxonomy prefetch bypasses generic and protected page lookup", () => {
  assert.match(source, /const documentWarmup = warmStorefrontDocument[\s\S]*await documentWarmup;/);
  assert.match(source, /if \(artifactRouteHydrationEnabled\) return;/);
  assert.match(documentWarmupSource, /#storefront-route-payload/);
  assert.match(documentWarmupSource, /queueStorefrontHydration\(JSON\.parse\(routePayload\)\)/);
  assert.match(documentWarmupSource, /#storefront-static-hydration-seeds/);
  assert.match(documentWarmupSource, /seeds\.forEach\(queueStorefrontHydration\)/);
  assert.match(documentWarmupSource, /queueStorefrontHydration\(await hydrationResponse\.json\(\)\)/);
  assert.match(documentWarmupSource, /await Promise\.all\(boundedAssets\.map\(loadHydrationAsset\)\)/);
  assert.match(documentWarmupSource, /signal: AbortSignal\.timeout\(2_000\)/);
  assert.match(source, /content-node:v3:/);
  assert.match(source, /\["product-category", "kategoria-produktu", "pro-cat", "pro-category"\]/);
  assert.match(source, /\["product-tag", "pro-tag"\]/);
  assert.match(source, /const taxonomy = commerceTaxonomyForPath\(pathname, languageCodes\)/);
  assert.match(source, /if \(taxonomy\) \{[\s\S]*getProductArchive\([\s\S]*return;/);
  assert.match(source, /refreshSimpleArchiveSnapshot\(cached, undefined,/);
  assert.match(source, /refreshSimpleProductSnapshot\(cached, identifier, languageCode\)/);
  assert.ok(
    source.indexOf("if (taxonomy)") < source.indexOf("getPageByUri(uri)"),
    "taxonomy routing must return before generic page prefetch",
  );
});

test("public author and post taxonomy archives bypass protected page lookup", () => {
  assert.match(source, /if \(prefix === "author" && slug\)/);
  assert.match(source, /prefix === "blog" && \["category", "tag"\]\.includes\(routeSegments\[1\]\)/);
  assert.match(source, /\["c", "t"\]\.includes\(prefix\)/);
  assert.match(source, /getAuthorArchive\(/);
  assert.match(source, /getPostTaxonomyArchive\(/);
  assert.ok(
    source.indexOf("if (publicArchive?.type") < source.indexOf("getPageByUri(uri)"),
    "public archive routing must return before generic page prefetch",
  );
});

test("post taxonomy seed, route and prefetch share one identity and key", () => {
  for (const input of [source, postArchivePageSource, prerenderSource]) {
    assert.match(input, /resolvePostTaxonomyArchiveIdentifier\(/);
    assert.match(input, /postTaxonomyArchiveCacheKey\(/);
  }
});

test("post prefetch uses the same backend URI and cache key as the post page", () => {
  assert.match(source, /const postUri = backendPostUriFromStorefrontPath\(pathname\)/);
  assert.match(source, /prefetchIncrementalData\(`post:\$\{postUri\}`, \(\) => getPostByUri\(postUri\)\)/);
  assert.match(source, /unprefixedSegments\[0\] === "blog"/);
});

test("flagship artifact pages reuse the seeded page lookup through the final renderer", () => {
  assert.match(contentNodeRouteSource, /const pageLookupCacheKey = `content-page-by-uri:v1:\$\{uri\}`/);
  assert.match(
    contentNodeRouteSource,
    /artifactRouteHydrationEnabled && page[\s\S]*pageCacheKey=\{pageLookupCacheKey\}/,
  );
  assert.match(
    contentNodeRouteSource,
    /artifactRouteHydrationEnabled && page && !isLoading && \(!nodeInfo \|\| nodeInfo\.type === "Page"\)/,
  );
  assert.match(contentNodeRouteSource, /artifactPageTypePending/);
});
