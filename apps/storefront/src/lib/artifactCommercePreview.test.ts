import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { artifactCommercePreview } from "./artifactCommercePreview.ts";

const route = "/products/example";
const archiveRoute = "/category/example";
const origin = "https://shop.example";
const product = {
  type: "product", postType: "product", databaseId: 12, uri: `${route}/`,
  title: "Example", excerpt: "Description", featuredImage: { url: "https://cdn.example/image.jpg", alt: "Example" },
  price: "99", inStock: true, variations: [{ price: "10" }], content: "<button>Buy</button>",
};
const archive = {
  type: "taxonomy", taxonomy: "product_cat", termId: 3, route: archiveRoute,
  title: "Category", description: "About the category",
  items: [
    { type: "product", databaseId: 12, title: "Example", uri: `${origin}${route}/`, price: "99", inStock: true },
    { type: "product", databaseId: 13, title: "External", uri: "https://other.example/product/" },
    { type: "post", databaseId: 14, title: "Not a product", uri: "/post/" },
  ],
};
function payload(path: string, value: unknown, locale = "en") {
  return {
    schemaVersion: 1, shellVersion: "shell-1", contentRevision: 593,
    generatedAt: "2026-01-01T00:00:00Z", expiresAt: "2026-01-01T00:05:00Z",
    entries: [
      { cacheKey: `artifact-route:v1:${path}`, value, dependencies: [`route:${path}`] },
      { cacheKey: `artifact-navigation:v1:${locale}`, value: {}, dependencies: ["menu:global"] },
    ],
  };
}

test("product preview explicitly excludes snapshot commerce and arbitrary HTML", () => {
  assert.deepEqual(
    artifactCommercePreview(payload(route, product), `${route}/`, "shell-1", "en", "product", { kind: "product" }, origin),
    {
      kind: "product", title: "Example", description: "Description",
      image: { url: "https://cdn.example/image.jpg", alt: "Example" }, items: [],
    },
  );
});

test("taxonomy preview includes only safe local product links and no prices", () => {
  assert.deepEqual(
    artifactCommercePreview(payload(archiveRoute, archive), archiveRoute, "shell-1", "en", "archive", { kind: "taxonomy", taxonomy: "category" }, origin),
    {
      kind: "taxonomy", title: "Category", description: "About the category", image: null,
      items: [{ id: 12, title: "Example", href: `${route}/`, image: null }],
    },
  );
});

test("preview rejects mismatched routes, shell, language, kind, taxonomy and duplicate entries", () => {
  const data = payload(archiveRoute, archive);
  const expected = { kind: "taxonomy", taxonomy: "category" } as const;
  assert.equal(artifactCommercePreview(data, "/wrong", "shell-1", "en", "archive", expected, origin), null);
  assert.equal(artifactCommercePreview(data, archiveRoute, "other", "en", "archive", expected, origin), null);
  assert.equal(artifactCommercePreview(data, archiveRoute, "shell-1", "pl", "archive", expected, origin), null);
  assert.equal(artifactCommercePreview(data, archiveRoute, "shell-1", "en", "product", expected, origin), null);
  assert.equal(artifactCommercePreview(data, archiveRoute, "shell-1", "en", "archive", { kind: "taxonomy", taxonomy: "tag" }, origin), null);
  assert.equal(artifactCommercePreview({ ...data, entries: [data.entries[0], ...data.entries] }, archiveRoute, "shell-1", "en", "archive", expected, origin), null);
  assert.equal(artifactCommercePreview(payload(route, { ...product, databaseId: 0 }), route, "shell-1", "en", "product", { kind: "product" }, origin), null);
});

test("preview rejects unsafe image URLs and never interprets content as markup", () => {
  const result = artifactCommercePreview(
    payload(route, { ...product, title: "<script>title</script>", featuredImage: { url: "javascript:alert(1)" } }),
    route, "shell-1", "en", "product", { kind: "product" }, origin,
  );
  assert.equal(result?.image, null);
  assert.equal(result?.title, "<script>title</script>");
});

test("live result, 404, errors, route changes and retry remain distinct", async () => {
  const productPage = await readFile(new URL("../pages/ProductMockupPage.tsx", import.meta.url), "utf8");
  const archivePage = await readFile(new URL("../pages/ProductTaxonomyArchivePage.tsx", import.meta.url), "utf8");
  const component = await readFile(new URL("../components/ArtifactCommercePreview.tsx", import.meta.url), "utf8");
  for (const page of [productPage, archivePage]) {
    assert.match(page, /initialPreview\.pathname === pathname/);
    assert.match(page, /initialPreview\.search === search/);
    assert.match(page, /initialPreview\.languageCode === languageCode/);
    assert.match(page, /\(isLoading \|\| error\) && artifactPreview/);
    assert.match(page, /return <NotFoundContent \/>/);
    assert.match(page, /refreshSeedImmediately: true/);
  }
  assert.match(component, /window\.location\.reload\(\)/);
  assert.doesNotMatch(component, /dangerouslySetInnerHTML|price|inStock|addItem/);
});
