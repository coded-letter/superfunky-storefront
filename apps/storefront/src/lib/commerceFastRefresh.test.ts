import assert from "node:assert/strict";
import test from "node:test";
import { refreshIncrementalData, seedIncrementalData } from "../../../../packages/sdk/src/incrementalData.ts";
import {
  mapProductCard,
  refreshSimpleArchiveSnapshot,
  refreshSimpleProductSnapshot,
  type CmsProductArchive,
  type CmsProductDetail,
  type RawProductCard,
} from "./commerce.ts";

const live = {
  __typename: "SimpleProduct" as const,
  id: "cHJvZHVjdDox",
  databaseId: 1,
  slug: "waffle",
  uri: "/sklep/waffle/",
  onSale: true,
  price: "8.00 zł",
  regularPrice: "10.00 zł",
  salePrice: "8.00 zł",
  stockStatus: "IN_STOCK",
  stockQuantity: 3,
  backordersAllowed: false,
  sku: "new-sku",
  currencyPrices: '{"EUR":2}',
  priceBehavior: "inherit",
  upsell: { nodes: [] },
  crossSell: { nodes: [] },
};

const card = mapProductCard({
  ...live,
  price: "10.00 zł",
  regularPrice: "10.00 zł",
  salePrice: null,
  onSale: false,
  name: "Waffle",
  shortDescription: "Saved description",
  engagementRating: { average: null, count: 0, guestCount: 0, authoredCount: 0, histogram: [0, 0, 0, 0, 0] },
  featured: false,
  image: null,
  galleryImages: null,
  productCategories: null,
  productTags: null,
  productBrands: null,
} as RawProductCard);
const detail = {
  id: card.id,
  databaseId: 1,
  slug: "waffle",
  uri: "/sklep/waffle/",
  languageCode: "pl",
  card,
  descriptionHtml: "Saved content",
  currencyPrices: {},
  priceBehavior: "inherit",
  upsells: [],
  crossSells: [],
} as CmsProductDetail;
const archive = {
  taxonomy: "category",
  id: "term-1",
  databaseId: 7,
  slug: "wafers",
  uri: "/category/wafers/",
  hasMoreProducts: false,
  products: [card],
  descriptionHtml: "Saved archive",
} as CmsProductArchive;
const liveArchive = {
  id: archive.id,
  databaseId: archive.databaseId,
  uri: archive.uri,
  products: { nodes: [{ databaseId: 1 }], pageInfo: { hasNextPage: false } },
};

test("simple product refresh requests only commerce fields and merges live values", async () => {
  let query = "";
  const cached = { ...detail, related: [card], upsells: [card], crossSells: [card] };
  const result = await refreshSimpleProductSnapshot(cached, "/sklep/waffle/", "pl", async <T>(text: string, vars: Record<string, unknown>) => {
    query = text;
    assert.deepEqual(vars, { id: "1" });
    return { data: { product: { ...live, upsell: { nodes: [{ databaseId: 1 }] }, crossSell: { nodes: [{ databaseId: 1 }] } } } as T };
  });

  assert.ok(result);
  assert.equal(result.descriptionHtml, "Saved content");
  assert.equal(result.card.priceAmount, 8);
  assert.equal(result.card.stockQuantity, 3);
  assert.deepEqual(result.currencyPrices, { EUR: 2 });
  assert.equal(result.sku, "new-sku");
  assert.equal(result.related, cached.related);
  assert.equal(result.upsells, cached.upsells);
  assert.equal(result.crossSells, cached.crossSells);
  assert.match(query, /upsell\(first: 12\).*databaseId/);
  assert.match(query, /crossSell\(first: 12\).*databaseId/);
  assert.doesNotMatch(query, /reviews|related|gallery|description/i);
});

test("simple product refresh falls back when linked products change or are unknown", async () => {
  const cached = { ...detail, upsells: [card], crossSells: [card] };
  const connections = { nodes: [{ databaseId: 1 }] };
  for (const product of [
    { ...live, upsell: { nodes: [] }, crossSell: connections },
    { ...live, upsell: connections, crossSell: { nodes: [{ databaseId: 2 }] } },
    { ...live, upsell: connections, crossSell: null },
  ]) {
    assert.equal(await refreshSimpleProductSnapshot(cached, "waffle", "pl", async <T>() => ({ data: { product } as T })), null);
  }
  const legacy = { ...detail };
  Reflect.deleteProperty(legacy, "upsells");
  assert.equal(await refreshSimpleProductSnapshot(legacy, "waffle", "pl", async <T>() => ({ data: { product: live } as T })), null);
  assert.ok(await refreshSimpleProductSnapshot(detail, "waffle", "pl", async <T>() => ({ data: { product: live } as T })));
});

test("changed linked products trigger the full product loader for a cached page", async () => {
  const key = "test:product-connection-change";
  seedIncrementalData(key, detail);
  const updated = { ...detail, upsells: [card], crossSells: [card] };
  let fullLoads = 0;
  const result = await refreshIncrementalData(
    key,
    async () => { fullLoads += 1; return updated; },
    (cached) => refreshSimpleProductSnapshot(cached, "waffle", "pl", async <T>() => ({
      data: { product: { ...live, upsell: { nodes: [{ databaseId: 1 }] }, crossSell: { nodes: [{ databaseId: 1 }] } } } as T,
    })),
  );
  assert.equal(fullLoads, 1);
  assert.deepEqual(result.upsells, [card]);
  assert.deepEqual(result.crossSells, [card]);
});
test("simple product refresh updates shipping applicability without penalizing old seeds", async () => {
  const cached = { ...detail, requiresShipping: true };
  const updated = await refreshSimpleProductSnapshot(cached, "/sklep/waffle/", "pl", async <T>(query: string) => {
    assert.match(query, /funkycommerceRequiresShipping/);
    return { data: { product: { ...live, funkycommerceRequiresShipping: false } } as T };
  });
  assert.equal(updated?.requiresShipping, false);
  const legacy = await refreshSimpleProductSnapshot(detail, "/sklep/waffle/", "pl", async <T>(query: string) => {
    assert.doesNotMatch(query, /funkycommerceRequiresShipping/);
    return { data: { product: live } as T };
  });
  assert.equal(legacy?.requiresShipping, null);
});

test("archive refresh batches products and preserves saved presentation", async () => {
  let calls = 0;
  const result = await refreshSimpleArchiveSnapshot(archive, async <T>(query: string, vars: Record<string, unknown>) => {
    calls += 1;
    assert.match(query, /p0: product/);
    assert.doesNotMatch(query, /reviews|related|gallery|description/i);
    assert.deepEqual(vars, { archiveId: "wafers", id0: "1" });
    return { data: { archive: liveArchive, p0: live } as T };
  });
  assert.equal(calls, 1);
  assert.equal(result?.products[0].priceAmount, 8);
  assert.equal(result?.products[0].subtitle, "Saved description");
  assert.equal(result?.descriptionHtml, "Saved archive");
});

test("archive refresh retains unchanged cards and changes only affected commerce values", async () => {
  const unchanged = { ...live, price: "10.00 zł", regularPrice: "10.00 zł", salePrice: null, onSale: false };
  const result = await refreshSimpleArchiveSnapshot(archive, async <T>() => ({ data: { archive: liveArchive, p0: unchanged } as T }));
  assert.equal(result?.products[0], card);
  const changed = await refreshSimpleArchiveSnapshot(archive, async <T>() => ({
    data: { archive: liveArchive, p0: { ...unchanged, stockStatus: "OUT_OF_STOCK", stockQuantity: 0, backordersAllowed: false } } as T,
  }));
  assert.notEqual(changed?.products[0], card);
  assert.equal(changed?.products[0].inStock, false);
  assert.equal(changed?.products[0].priceAmount, card.priceAmount);
});

test("brand refresh validates identity and membership while updating only commerce fields", async () => {
  const brand: CmsProductArchive = { ...archive, taxonomy: "brand", slug: "acme", uri: "/product-brand/acme/", languageCode: "pl" };
  const term = { ...liveArchive, uri: brand.uri };
  const expected = { taxonomy: "brand" as const, identifier: brand.uri, idType: "URI" as const, languageCode: "pl" };
  const result = await refreshSimpleArchiveSnapshot(brand, async <T>(query: string, vars: Record<string, unknown>) => {
    assert.match(query, /archive: productBrand\(/);
    assert.deepEqual(vars, { archiveId: "acme", id0: "1" });
    return { data: { archive: term, p0: live } as T };
  }, expected);
  assert.equal(result?.taxonomy, "brand");
  assert.equal(result?.descriptionHtml, brand.descriptionHtml);
  assert.equal(result?.products[0].priceAmount, 8);
  assert.equal(result?.products[0].stockQuantity, 3);
  assert.equal(await refreshSimpleArchiveSnapshot(brand, async <T>() => ({
    data: { archive: { ...term, products: { nodes: [{ databaseId: 2 }], pageInfo: { hasNextPage: false } } }, p0: live } as T,
  }), expected), null);
  assert.equal(await refreshSimpleArchiveSnapshot(brand, undefined, { ...expected, identifier: "/product-brand/other/" }), null);
});

test("archive refresh rejects changed, incomplete, duplicate, or mismatched membership", async () => {
  const cases = [
    { ...liveArchive, id: "other" },
    { ...liveArchive, uri: "/wrong/" },
    { ...liveArchive, products: { nodes: [{ databaseId: 2 }], pageInfo: { hasNextPage: false } } },
    { ...liveArchive, products: { nodes: [{ databaseId: 1 }], pageInfo: { hasNextPage: true } } },
    { ...liveArchive, products: { nodes: [], pageInfo: { hasNextPage: false } } },
  ];
  for (const term of cases) {
    assert.equal(await refreshSimpleArchiveSnapshot(archive, async <T>() => ({ data: { archive: term, p0: live } as T })), null);
  }
  assert.equal(await refreshSimpleArchiveSnapshot({ ...archive, hasMoreProducts: true }), null);
  const expected = { taxonomy: "tag" as const, identifier: archive.uri, idType: "URI" as const, languageCode: "pl" };
  assert.equal(await refreshSimpleArchiveSnapshot(archive, undefined, expected), null);
});

test("fast refresh refuses wrong identity, missing fields, wrong language and unsupported types", async () => {
  const request = async <T>() => ({ data: { product: { ...live, id: "other" }, p0: { ...live, stockStatus: undefined } } as T });
  assert.equal(await refreshSimpleProductSnapshot(detail, "/sklep/waffle/", "pl", request), null);
  assert.equal(await refreshSimpleProductSnapshot(detail, "/sklep/waffle/", "en", request), null);
  assert.equal(await refreshSimpleArchiveSnapshot(archive, request), null);
  const variable = { ...card, commerceProductType: "variable" as const };
  assert.equal(await refreshSimpleArchiveSnapshot({ ...archive, products: [variable] }, request), null);
  assert.equal(await refreshSimpleArchiveSnapshot({ ...archive, products: Array(25).fill(card) }, request), null);
});

test("fast refresh fails closed when GraphQL returns errors", async () => {
  const request = async <T>() => ({ data: null as T | null, errors: [{ message: "unsupported field" }] });
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await refreshSimpleProductSnapshot(detail, "waffle", "pl", request), null);
    assert.equal(await refreshSimpleArchiveSnapshot(archive, request), null);
  } finally {
    console.warn = originalWarn;
  }
});
