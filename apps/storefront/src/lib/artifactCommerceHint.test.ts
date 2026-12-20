import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { artifactCommerceHint } from "./artifactCommerceHint.ts";
import { createPendingRequestRegistry } from "./artifactCommerceWarmup.ts";

const route = "/kategoria-produktu/gluten-free";
const productRoute = "/sklep/example";
const metadata = {
  schemaVersion: 1,
  shellVersion: "shell-1",
  contentRevision: 593,
  generatedAt: "2026-01-01T00:00:00Z",
  expiresAt: "2026-01-01T00:05:00Z",
};
function payload(path: string, value: Record<string, unknown>, locale = "pl") {
  return {
    ...metadata,
    entries: [
      { cacheKey: `artifact-route:v1:${path}`, value, dependencies: [`route:${path}`] },
      { cacheKey: `artifact-navigation:v1:${locale}`, value: {}, dependencies: ["menu:global"] },
    ],
  };
}
const product = { type: "product", postType: "product", databaseId: 12, uri: `${productRoute}/` };
const category = { type: "taxonomy", taxonomy: "product_cat", termId: 9, route };

test("recognizes route-matched product and supported WooCommerce taxonomies as live-request hints", () => {
  assert.deepEqual(artifactCommerceHint(payload(productRoute, product), `${productRoute}/`, "shell-1", "pl", "product"), { kind: "product" });
  for (const [taxonomy, expected] of [["product_cat", "category"], ["product_tag", "tag"], ["product_brand", "brand"]] as const) {
    assert.deepEqual(
      artifactCommerceHint(payload(route, { ...category, taxonomy }), `${route}/`, "shell-1", "PL", "archive"),
      { kind: "taxonomy", taxonomy: expected },
    );
  }
});

test("rejects ambiguous identity, wrong shell, locale, DOM kind, and unsupported taxonomy", () => {
  const good = payload(route, category);
  assert.equal(artifactCommerceHint(good, "/another", "shell-1", "pl", "archive"), null);
  assert.equal(artifactCommerceHint(good, route, "another-shell", "pl", "archive"), null);
  assert.equal(artifactCommerceHint(good, route, "shell-1", "en", "archive"), null);
  assert.equal(artifactCommerceHint(good, route, "shell-1", "pl", "product"), null);
  assert.equal(artifactCommerceHint(payload(route, { ...category, route: "/other" }), route, "shell-1", "pl", "archive"), null);
  assert.equal(artifactCommerceHint(payload(route, { ...category, termId: 0 }), route, "shell-1", "pl", "archive"), null);
  assert.equal(artifactCommerceHint(payload(route, { ...category, taxonomy: "category" }), route, "shell-1", "pl", "archive"), null);
  assert.equal(artifactCommerceHint(payload(productRoute, { ...product, uri: "/shop/other/" }), productRoute, "shell-1", "pl", "product"), null);
  assert.equal(artifactCommerceHint({ ...good, schemaVersion: 2 }, route, "shell-1", "pl", "archive"), null);
  assert.equal(artifactCommerceHint(null, route, "shell-1", "pl", "archive"), null);
});

test("artifact hints only start live requests and never seed commerce models", async () => {
  const source = await readFile(new URL("../pages/ContentNodeRoute.tsx", import.meta.url), "utf8");
  assert.match(source, /artifactCommerceHint\(payload, pathname, shell, languageCode, visibleKind\)/);
  assert.match(source, /getWarmedProduct\(identifier, languageCode\)/);
  assert.match(source, /getWarmedProductArchive\(/);
  assert.doesNotMatch(source, /seedIncrementalData|seedStorefrontHydration/);
  assert.match(source, /normal route loading remains available/);
  const productPage = await readFile(new URL("../pages/ProductMockupPage.tsx", import.meta.url), "utf8");
  const archivePage = await readFile(new URL("../pages/ProductTaxonomyArchivePage.tsx", import.meta.url), "utf8");
  assert.match(productPage, /\(\) => getWarmedProduct\(identifier, languageCode\)/);
  assert.match(archivePage, /\(\) => getWarmedProductArchive\(/);
  assert.match(productPage, /refreshSeedImmediately: true/);
  assert.match(archivePage, /refreshSeedImmediately: true/);
});

test("pending live requests are shared only for the same key and discarded when settled", async () => {
  const request = createPendingRequestRegistry<string>();
  let resolve!: (value: string) => void;
  let calls = 0;
  const first = request("product:pl", () => {
    calls += 1;
    return new Promise<string>((done) => { resolve = done; });
  });
  const same = request("product:pl", async () => "unexpected");
  const otherLanguage = request("product:en", async () => "english");
  assert.equal(first, same);
  assert.equal(await otherLanguage, "english");
  resolve("polish");
  assert.equal(await first, "polish");
  assert.equal(calls, 1);
  assert.equal(await request("product:pl", async () => "fresh"), "fresh");
});

test("failed warmup does not poison future live requests", async () => {
  const request = createPendingRequestRegistry<string>();
  await assert.rejects(request("archive", async () => { throw new Error("offline"); }), /offline/);
  assert.equal(await request("archive", async () => "recovered"), "recovered");
});
