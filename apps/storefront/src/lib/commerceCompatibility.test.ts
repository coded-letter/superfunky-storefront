import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  assertNoCommerceGraphqlErrors,
  createCompatibleProductDetailQuery,
  createCoreProductDetailQuery,
  createProductQueryWithoutBrands,
  isMissingProductBrandSchemaError,
  isMissingProductOptionalFieldSchemaError,
  isMissingProductRootSchemaError,
  requestCommerceWithFallback,
  requestCommerceWithFallbackChain,
  requestCatalogWithFallback,
  requestCompatibleCatalog,
  requestOptionalCommerceRoot,
  type CommerceGraphqlRequester,
} from "./commerceGraphqlCompatibility.ts";
import {
  getCompatibilityRetryCount,
  resetCompatibilityRetryCountForTests,
} from "./contentReadinessInstrumentation.ts";
import { shouldPreferUnscopedCommerceQueries } from "./profileGraphqlCompatibility.ts";
import {
  COMPATIBLE_FEATURED_PRODUCT_QUERY,
  CORE_FEATURED_PRODUCT_QUERY,
  FEATURED_PRODUCT_QUERY,
  PRODUCT_CARD_FIELDS,
  PRODUCT_LIST_CARD_FIELDS,
  archiveQuery,
  mapStoreApiCatalogProduct,
  mapProductCard,
  normalizeProductTaxonomyIdentifier,
  storeApiCatalogUrl,
  type RawProductCard,
} from "./commerce.ts";

const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

test("localized Woo product permalinks route to product details", () => {
  assert.match(appSource, /path="\/sklep\/:slug" element=\{<ProductMockupPage \/>}/);
  assert.match(appSource, /path="\/produkt\/:slug" element=\{<ProductMockupPage \/>}/);
  assert.match(appSource, /path="\/kategoria-produktu\/\*" element=\{<ProductCategoryMockupPage \/>}/);
});

test("single-locale commerce avoids language filters that can silently hide products", () => {
  assert.equal(shouldPreferUnscopedCommerceQueries("full", ["en"]), true);
  assert.equal(shouldPreferUnscopedCommerceQueries("full", ["pl", "en"]), false);
  assert.equal(shouldPreferUnscopedCommerceQueries("shop", ["en", "pl"]), true);
});

test("Woo Store API catalog products map into shortcode product cards", () => {
  const product = mapProductCard(mapStoreApiCatalogProduct({
    id: 500,
    name: "Keep Fighting",
    slug: "keep-fighting",
    permalink: "https://backend.example/sklep/keep-fighting/",
    type: "simple",
    is_in_stock: true,
    prices: {
      price: "12900",
      regular_price: "12900",
      currency_code: "PLN",
      currency_minor_unit: 2,
    },
    images: [{ id: 9, src: "https://backend.example/image.webp", alt: "Product" }],
    categories: [{ id: 20, name: "Koszulki", slug: "koszulki" }],
  }));

  assert.equal(product.name, "Keep Fighting");
  assert.equal(product.uri, "/sklep/keep-fighting/");
  assert.equal(product.priceAmount, 129);
  assert.deepEqual(product.categorySlugs, ["koszulki"]);
  assert.equal(product.inStock, true);
});

test("product card titles decode one layer of HTML entities as text", () => {
  const product = mapProductCard(mapStoreApiCatalogProduct({
    id: 1,
    name: "Paluszki &#8211; &amp; &trade; &amp;amp;",
    slug: "paluszki",
    permalink: "https://backend.example/produkt/paluszki/",
    categories: [
      { id: 1, name: "Chips", slug: "chips" },
      { id: 2, name: "Słodycze", slug: "slodycze" },
    ],
  }));
  assert.equal(product.name, "Paluszki – & ™ &amp;");
  assert.equal(product.category, "Chips");
  assert.deepEqual(product.categoryNames, ["Chips", "Słodycze"]);
});

test("product detail loading falls back to the Woo Store API when WooGraphQL omits products", () => {
  const source = readFileSync(new URL("./commerce.ts", import.meta.url), "utf8");
  assert.match(source, /if \(!data\?\.product\) return getStoreApiProductDetail\(slug, languageCode\)/);
  assert.match(source, /wc\/store\/v1\/products\?slug=/);
  assert.match(source, /const variationPayload = product\.type === "variable" \? product\.variations \|\| \[\] : \[\]/);
  assert.match(source, /variationOptions,\s*variationCombos,/);
});

test("single-locale catalogs merge current Store API products with GraphQL products", () => {
  const source = readFileSync(new URL("./commerce.ts", import.meta.url), "utf8");
  assert.match(source, /const storeApiRequest = configuredLanguageCodes\.length <= 1\s*\?\s*getOptionalStoreApiCatalogProducts\("catalog"\)/);
  assert.match(source, /const storeApiRequest[\s\S]*?await Promise\.all\([\s\S]*?fetchArchiveNodesInBatches[\s\S]*?const storeApiResult = await storeApiRequest/);
  assert.match(source, /\.\.\.storeApiProducts\.filter/);
  assert.match(source, /fetchRestArchiveNodes<StoreApiCatalogProduct>\(storeApiCatalogUrl\(endpoint, filter\)\)/);
  assert.match(source, /const availability = await isRestRouteAvailable\(route\)/);
  assert.match(source, /Store API \$\{context\} enrichment failed; preserving authoritative GraphQL data/);
});

test("successful GraphQL archives survive optional Store API enrichment failures", () => {
  const source = readFileSync(new URL("./commerce.ts", import.meta.url), "utf8");
  assert.match(
    source,
    /const archivePages = fetchArchiveNodesInBatches[\s\S]*const enrichment = getStoreApiProductArchive\([\s\S]*ok: false as const[\s\S]*Promise\.all\(\[[\s\S]*archivePages,[\s\S]*enrichment,[\s\S]*preserving the GraphQL archive/,
  );
  assert.match(source, /if \(!initialData\?\.archive[\s\S]*return getStoreApiProductArchive/);
});

test("archive enrichment scopes Store API queries to known category, tag, or brand IDs", () => {
  for (const taxonomy of ["category", "tag", "brand"] as const) {
    const url = new URL(storeApiCatalogUrl("https://example.test/wp-json/wc/store/v1/products", { taxonomy, id: 42 }));
    assert.equal(url.searchParams.get(taxonomy), "42");
    assert.equal([...url.searchParams].length, 1);
  }
  assert.equal(new URL(storeApiCatalogUrl("https://example.test/products")).search, "");
  const source = readFileSync(new URL("./commerce.ts", import.meta.url), "utf8");
  assert.match(source, /getStoreApiCatalogProducts\(termId !== undefined \? \{ taxonomy, id: termId \} : undefined\)/);
  assert.match(source, /product\[termKey\]\?\.nodes\.some\(\(term\) => term\.slug === slug\)/);
});

test("nested product category archives preserve the hierarchy for URI lookup and use the leaf slug for products", () => {
  assert.deepEqual(
    normalizeProductTaxonomyIdentifier("/pro-cat/automaty-vendingowe/napoje-zimne/"),
    {
      uri: "/pro-cat/automaty-vendingowe/napoje-zimne/",
      hierarchicalSlug: "automaty-vendingowe/napoje-zimne",
      slug: "napoje-zimne",
    },
  );
  assert.match(archiveQuery("category"), /children\(first: 50, where: \{ hideEmpty: true \}\)/);
  assert.match(archiveQuery("category"), /localizedProducts: products[\s\S]*category: \$taxonomySlug/);
});

test("backorderable products remain purchasable even when stock is exhausted", () => {
  const source = readFileSync(new URL("./commerce.ts", import.meta.url), "utf8");
  assert.match(source, /product\.backordersAllowed === true\s*\?\s*true/);
});

test("catalog product cards request gallery images for the gallery variant", () => {
  assert.match(PRODUCT_LIST_CARD_FIELDS, /\bgalleryImages\s*\(\s*first:\s*12\s*\)/);
  assert.match(PRODUCT_LIST_CARD_FIELDS, /\bgalleryImages[\s\S]*\bsourceUrl\b/);
  assert.equal((PRODUCT_LIST_CARD_FIELDS.match(/sourceUrl\(size: MEDIUM_LARGE\)/g) || []).length, 3);
  assert.equal((FEATURED_PRODUCT_QUERY.match(/sourceUrl\(size: MEDIUM_LARGE\)/g) || []).length, 3);
  assert.doesNotMatch(PRODUCT_CARD_FIELDS, /sourceUrl\(size:/);
});

test("catalog product cards preserve both descriptions for quick-view ordering", () => {
  assert.match(PRODUCT_LIST_CARD_FIELDS, /\bshortDescription\(format: RENDERED\)/);
  assert.match(PRODUCT_LIST_CARD_FIELDS, /\bdescription\(format: RENDERED\)/);

  const product: RawProductCard = {
    __typename: "SimpleProduct",
    id: "described-product",
    databaseId: 4972,
    slug: "described-product",
    uri: "/product/described-product/",
    name: "Described product",
    shortDescription: "<p>Short description</p>",
    description: "<p>Long <strong>description</strong></p>",
    engagementRating: {
      average: null,
      count: 0,
      guestCount: 0,
      authoredCount: 0,
      histogram: [0, 0, 0, 0, 0],
    },
    featured: false,
    onSale: false,
    image: null,
    galleryImages: null,
    productCategories: null,
    productTags: null,
    productBrands: null,
    price: "€10.00",
    regularPrice: "€10.00",
    salePrice: null,
    stockStatus: "IN_STOCK",
    stockQuantity: 1,
  };

  assert.equal(mapProductCard(product).subtitle, "Short description");
  assert.equal(mapProductCard(product).longDescription, "Long description");
});

test("featured WooCommerce products are preserved for the empty-cart promotion", () => {
  const product: RawProductCard = {
    __typename: "SimpleProduct",
    id: "featured-product",
    databaseId: 4970,
    slug: "featured-product",
    uri: "/product/featured-product/",
    name: "Featured product",
    shortDescription: null,
    engagementRating: {
      average: null,
      count: 0,
      guestCount: 0,
      authoredCount: 0,
      histogram: [0, 0, 0, 0, 0],
    },
    featured: true,
    onSale: false,
    image: null,
    galleryImages: null,
    productCategories: null,
    productTags: null,
    productBrands: null,
    price: "€10.00",
    regularPrice: "€10.00",
    salePrice: null,
    stockStatus: "IN_STOCK",
    stockQuantity: 1,
  };

  assert.equal(mapProductCard(product).featured, true);
  assert.match(
    FEATURED_PRODUCT_QUERY,
    /products\(first: \$first, after: \$after, where: \{ featured: true, language: \$language \}\)/,
  );
  assert.match(FEATURED_PRODUCT_QUERY, /pageInfo \{ hasNextPage endCursor \}/);
  assert.match(COMPATIBLE_FEATURED_PRODUCT_QUERY, /language: \$language/);
  assert.doesNotMatch(COMPATIBLE_FEATURED_PRODUCT_QUERY, /\bproductBrands\b/);
  assert.doesNotMatch(CORE_FEATURED_PRODUCT_QUERY, /language: \$language/);
  assert.match(FEATURED_PRODUCT_QUERY, /variations\(first: 50\)/);
  assert.match(appSource, /getFeaturedProducts\(languageBackendCode, showAllCartPromotedProducts\)/);
  assert.match(
    appSource,
    /featuredProducts=\{[\s\S]*?isBackendConfigured[\s\S]*?featuredProducts\?\.map\(\(product\) =>[\s\S]*?formatProductCardCurrency\(product, formatBaseAmount\)\) \?\? \[][\s\S]*?: MOCK_PRODUCTS\.slice\(0, 4\)/,
  );
});

test("variable product cards preserve parent stock when the backend exposes no variations", () => {
  const product: RawProductCard = {
    __typename: "VariableProduct",
    id: "out-of-stock-variable",
    databaseId: 4971,
    slug: "out-of-stock-variable",
    uri: "/product/out-of-stock-variable/",
    name: "Out-of-stock variable",
    shortDescription: null,
    engagementRating: {
      average: null,
      count: 0,
      guestCount: 0,
      authoredCount: 0,
      histogram: [0, 0, 0, 0, 0],
    },
    featured: true,
    onSale: false,
    image: null,
    galleryImages: null,
    productCategories: null,
    productTags: null,
    productBrands: null,
    price: null,
    regularPrice: null,
    salePrice: null,
    stockStatus: "OUT_OF_STOCK",
    stockQuantity: null,
    variations: { nodes: [] },
  };

  const card = mapProductCard(product);
  assert.equal(card.inStock, false);
  assert.equal(card.stockStatus, "OUT_OF_STOCK");
  assert.equal(card.variations?.length, 0);
});

test("product detail fallback removes optional fields without losing core commerce data", () => {
  const query = `
    product {
      name
      galleryImages { nodes { sourceUrl } }
      headlessDescription
      headlessShortDescription
      currencyPrices
      priceBehavior
      language { code }
      translations {
        databaseId
        uri
        language { code }
      }
      seo { title }
      ... on SimpleProduct {
        price
        stockStatus
      }
      ... on ExternalProduct {
        buttonText
        externalUrl
      }
    }`;
  const compatibleQuery = createCompatibleProductDetailQuery(query, "title");

  for (const field of [
    "headlessDescription",
    "headlessShortDescription",
    "currencyPrices",
    "priceBehavior",
    "translations",
    "buttonText",
  ]) {
    assert.doesNotMatch(compatibleQuery, new RegExp(`\\b${field}\\b`));
  }
  assert.doesNotMatch(compatibleQuery, /\blanguage\s*\{/);
  assert.doesNotMatch(compatibleQuery, /\bseo\s*\{/);
  assert.match(compatibleQuery, /\bgalleryImages\b/);
  assert.match(compatibleQuery, /\bprice\b/);
  assert.match(compatibleQuery, /\bstockStatus\b/);
  assert.match(compatibleQuery, /\bexternalUrl\b/);
});

test("core product detail removes only schema extensions and preserves theme commerce fields", () => {
  const query = `
    product {
      name
      headlessDescription
      headlessShortDescription
      currencyPrices
      priceBehavior
      language { code }
      translations { uri language { code } }
      seo { title }
      ... on ExternalProduct { buttonText externalUrl }
    }`;
  const coreQuery = createCoreProductDetailQuery(query);

  assert.doesNotMatch(coreQuery, /\blanguage\s*\{|\btranslations\s*\{|\bseo\s*\{/);
  assert.match(coreQuery, /\bheadlessDescription\b|\bheadlessShortDescription\b/);
  assert.match(coreQuery, /\bcurrencyPrices\b|\bpriceBehavior\b|\bbuttonText\b|\bexternalUrl\b/);
});

test("no-brand compatibility removes only nested product brand selections", () => {
  const query = `
    query Catalog {
      products {
        nodes {
          name
          productBrands { nodes { name uri } }
          productCategories { nodes { name uri } }
        }
      }
    }`;
  const compatible = createProductQueryWithoutBrands(query);

  assert.doesNotMatch(compatible, /\bproductBrands\b/);
  assert.match(compatible, /\bproducts\b/);
  assert.match(compatible, /\bproductCategories\b/);
});

test("product root compatibility errors require the RootQuery context", () => {
  assert.equal(
    isMissingProductRootSchemaError([
      { message: 'Cannot query field "products" on type "RootQuery".' },
    ]),
    true,
  );
  assert.equal(
    isMissingProductRootSchemaError([
      { message: 'Unknown type "LanguageCodeFilterEnum".' },
      { message: 'Cannot query field "products" on type "RootQuery".' },
    ]),
    true,
  );
  assert.equal(
    isMissingProductRootSchemaError([
      { message: 'Unknown type "SimpleProduct".' },
      { message: 'Unknown type "ProductCategoryIdType".' },
      { message: 'Value "PRODUCT" does not exist in "ContentTypeEnum" enum.' },
      { message: 'Cannot query field "products" on type "RootQuery".' },
    ]),
    true,
  );
  assert.equal(
    isMissingProductRootSchemaError([
      { message: 'Unknown type "SimpleProduct".' },
    ]),
    false,
  );
  assert.equal(
    isMissingProductRootSchemaError([
      { message: 'Cannot query field "products" on type "ProductCategory".' },
    ]),
    false,
  );
  assert.equal(
    isMissingProductRootSchemaError([
      { message: 'Cannot query field "productBrands" on type "Product".' },
    ]),
    false,
  );
});

test("missing brand archives recognize the complete validation family without hiding runtime errors", async () => {
  const missingBrandErrors = [
    { message: 'Cannot query field "productBrand" on type "RootQuery".' },
    { message: 'Unknown type "ProductBrandIdType".' },
    { message: 'Field "productBrand" is not defined by type "RootQueryToProductConnectionWhereArgs".' },
    { message: 'Field "productBrand" is not defined by type "RootQueryToProductUnionConnectionWhereArgs".' },
    { message: 'Field "language" is not defined by type "RootQueryToProductBrandConnectionWhereArgs".' },
    { message: 'Cannot query field "productBrands" on type "Product".' },
  ];
  assert.equal(isMissingProductBrandSchemaError(missingBrandErrors), true);
  assert.equal(isMissingProductRootSchemaError(missingBrandErrors), true);
  assert.equal(
    isMissingProductBrandSchemaError([
      ...missingBrandErrors,
      { message: "Product brand resolver timed out." },
    ]),
    false,
  );

  const queries: string[] = [];
  const request: CommerceGraphqlRequester = async <T>(query: string) => {
    queries.push(query);
    return { data: null, errors: missingBrandErrors };
  };
  assert.equal(
    await requestCommerceWithFallback(request, "brand archive", "compatible archive", {}, () => false),
    null,
  );
  assert.deepEqual(queries, ["brand archive"]);
});

test("product optional-field compatibility errors remain narrowly scoped", () => {
  assert.equal(
    isMissingProductOptionalFieldSchemaError([
      { message: 'Unknown type "LanguageCodeFilterEnum".' },
    ]),
    true,
  );
  assert.equal(
    isMissingProductOptionalFieldSchemaError([
      { message: 'Field "language" is not defined by type "RootQueryToProductUnionConnectionWhereArgs".' },
      { message: 'Cannot query field "translations" on type "Product".' },
    ]),
    true,
  );
  assert.equal(
    isMissingProductOptionalFieldSchemaError([
      {
        message: "The field &#039;language&#039; on Type &#039;Product&#039; is configured to return &#039;ContentLanguage&#039; which is a non-existent Type in the Schema.",
      },
    ]),
    true,
  );
  assert.equal(
    isMissingProductOptionalFieldSchemaError([
      { message: 'Cannot query field "products" on type "RootQuery".' },
    ]),
    false,
  );
  assert.equal(
    isMissingProductOptionalFieldSchemaError([
      { message: 'Cannot query field "productBrands" on type "Product".' },
    ]),
    true,
  );
  assert.equal(
    isMissingProductOptionalFieldSchemaError([
      { message: "The backend timed out while resolving products." },
    ]),
    false,
  );
});

test("compatible catalog isolates unavailable root connections without discarding valid sections", async () => {
  type Catalog = {
    products: { nodes: string[] } | null;
    productCategories: { nodes: string[] } | null;
    productTags: { nodes: string[] } | null;
  };
  const request: CommerceGraphqlRequester = async <T>(query: string) => {
    if (query === "categories") {
      return {
        data: null,
        errors: [{ message: 'Cannot query field "productCategories" on type "RootQuery".' }],
      };
    }
    const field = query as keyof Catalog;
    return { data: { [field]: { nodes: [query] } } as T };
  };

  const catalog = await requestCompatibleCatalog<Catalog>(request, [
    { field: "products", query: "products" },
    { field: "productCategories", query: "categories" },
    { field: "productTags", query: "productTags" },
  ]);

  assert.deepEqual(catalog.products, { nodes: ["products"] });
  assert.equal(catalog.productCategories, null);
  assert.deepEqual(catalog.productTags, { nodes: ["productTags"] });
});

test("compatible catalog treats the Woo-only product review enum as absent on blog schemas", async () => {
  type Catalog = {
    products: { nodes: string[] } | null;
    reviews: { nodes: string[] } | null;
  };
  const request: CommerceGraphqlRequester = async <T>(query: string) => query === "reviews"
    ? {
        data: null,
        errors: [
          { message: 'Value "PRODUCT" does not exist in "ContentTypeEnum" enum.' },
          { message: 'Unknown type "Product".' },
        ],
      }
    : { data: { products: null } as T };

  const catalog = await requestCompatibleCatalog<Catalog>(request, [
    { field: "products", query: "products" },
    { field: "reviews", query: "reviews" },
  ]);

  assert.equal(catalog.products, null);
  assert.equal(catalog.reviews, null);
});

test("Woo-only catalog retries the exact no-Polylang validation batch", async () => {
  type Catalog = {
    products: { nodes: string[] } | null;
    productCategories: { nodes: string[] } | null;
  };
  const requestedQueries: string[] = [];
  const request: CommerceGraphqlRequester = async <T>(query: string) => {
    requestedQueries.push(query);
    if (query === "primary") {
      return {
        data: null,
        errors: [
          { message: 'Unknown type "LanguageCodeFilterEnum".' },
          { message: 'Field "language" is not defined by type "RootQueryToProductConnectionWhereArgs".' },
        ],
      };
    }
    const field = query as keyof Catalog;
    return { data: { [field]: { nodes: [query] } } as T };
  };

  const result = await requestCatalogWithFallback<Catalog>(
    request,
    "primary",
    { language: "EN" },
    [
      { field: "products", query: "products" },
      { field: "productCategories", query: "productCategories" },
    ],
    isMissingProductOptionalFieldSchemaError,
  );

  assert.equal(result.usesCompatibilityFallback, true);
  assert.deepEqual(result.data.products, { nodes: ["products"] });
  assert.deepEqual(result.data.productCategories, { nodes: ["productCategories"] });
  assert.deepEqual(requestedQueries, ["primary", "products", "productCategories"]);
});

test("missing product brands retry a scoped catalog query without unscoping products", async () => {
  type Catalog = {
    products: { nodes: string[] } | null;
  };
  const requestedQueries: string[] = [];
  const request: CommerceGraphqlRequester = async <T>(query: string) => {
    requestedQueries.push(query);
    if (query === "localized with brands") {
      return {
        data: null,
        errors: [{ message: 'Cannot query field "productBrands" on type "Product".' }],
      };
    }
    if (query === "localized without brands") {
      return { data: { products: { nodes: ["English product"] } } as T };
    }
    throw new Error("The unscoped compatibility operation must not run");
  };

  const result = await requestCatalogWithFallback<Catalog>(
    request,
    "localized with brands",
    { language: "EN" },
    [{ field: "products", query: "unscoped products" }],
    isMissingProductOptionalFieldSchemaError,
    false,
    "localized without brands",
  );

  assert.equal(result.usesCompatibilityFallback, false);
  assert.deepEqual(result.data.products, { nodes: ["English product"] });
  assert.deepEqual(requestedQueries, ["localized with brands", "localized without brands"]);
});

test("free-profile commerce starts with compatible operations and never sends invalid rich queries", async () => {
  type Catalog = {
    products: { nodes: string[] } | null;
    productCategories: { nodes: string[] } | null;
  };
  const catalogQueries: string[] = [];
  const catalogRequest: CommerceGraphqlRequester = async <T>(query: string) => {
    catalogQueries.push(query);
    const field = query as keyof Catalog;
    return { data: { [field]: { nodes: [query] } } as T };
  };
  const catalog = await requestCatalogWithFallback<Catalog>(
    catalogRequest,
    "rich",
    { language: "EN" },
    [
      { field: "products", query: "products" },
      { field: "productCategories", query: "productCategories" },
    ],
    isMissingProductOptionalFieldSchemaError,
    true,
  );
  assert.equal(catalog.usesCompatibilityFallback, true);
  assert.deepEqual(new Set(catalogQueries), new Set(["products", "productCategories"]));
  assert.equal(catalogQueries.includes("rich"), false);

  const detailQueries: string[] = [];
  const detailRequest: CommerceGraphqlRequester = async <T>(query: string) => {
    detailQueries.push(query);
    return { data: { product: { id: "product-1" } } as T };
  };
  const detail = await requestCommerceWithFallback<{ product: { id: string } }>(
    detailRequest,
    "rich",
    "compatible",
    { slug: "hat" },
    isMissingProductOptionalFieldSchemaError,
    true,
  );
  assert.deepEqual(detail, { product: { id: "product-1" } });
  assert.deepEqual(detailQueries, ["compatible"]);
});

test("independent compatible catalog operations run concurrently", async () => {
  let active = 0;
  let maxActive = 0;
  const request: CommerceGraphqlRequester = async <T>(query: string) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 0));
    active -= 1;
    return { data: { [query]: { nodes: [] } } as T };
  };

  await requestCompatibleCatalog(request, [
    { field: "products", query: "products" },
    { field: "productCategories", query: "productCategories" },
    { field: "productTags", query: "productTags" },
  ]);

  assert.equal(maxActive, 3);
});

test("catalog compatibility rejects unrelated errors even when partial data exists", async () => {
  const request: CommerceGraphqlRequester = async <T>() => ({
    data: { products: { nodes: [] } } as T,
    errors: [{ message: "Database connection failed" }],
  });

  await assert.rejects(
    requestCompatibleCatalog(request, [{ field: "products", query: "products" }]),
    /Database connection failed/,
  );
});

test("detail and archive compatibility retry once and reject errors from the fallback", async () => {
  const queries: string[] = [];
  const successfulRequest: CommerceGraphqlRequester = async <T>(query: string) => {
    queries.push(query);
    if (query === "primary") {
      return {
        data: null,
        errors: [{ message: 'Cannot query field "seo" on type "Product".' }],
      };
    }
    return { data: { product: { id: "product-1" } } as T };
  };

  const data = await requestCommerceWithFallback<{ product: { id: string } }>(
    successfulRequest,
    "primary",
    "compatible",
    { slug: "example" },
    isMissingProductOptionalFieldSchemaError,
  );
  assert.deepEqual(data, { product: { id: "product-1" } });
  assert.deepEqual(queries, ["primary", "compatible"]);

  const failingRequest: CommerceGraphqlRequester = async <T>(query: string) => query === "primary"
    ? {
        data: null,
        errors: [{ message: 'Cannot query field "seo" on type "ProductCategory".' }],
      }
    : {
        data: { archive: { id: "category-1" } } as T,
        errors: [{ message: "Archive resolver failed" }],
      };

  await assert.rejects(
    requestCommerceWithFallback(
      failingRequest,
      "primary",
      "compatible",
      {},
      isMissingProductOptionalFieldSchemaError,
    ),
    /Archive resolver failed/,
  );
});

test("brand directory treats an absent RootQuery connection as optional but surfaces other failures", async () => {
  const missingRoot: CommerceGraphqlRequester = async () => ({
    data: null,
    errors: [{ message: 'Cannot query field "productBrands" on type "RootQuery".' }],
  });
  assert.equal(await requestOptionalCommerceRoot(missingRoot, "brands", {}), null);

  const resolverFailure: CommerceGraphqlRequester = async <T>() => ({
    data: { productBrands: null } as T,
    errors: [{ message: "Brand resolver failed" }],
  });
  await assert.rejects(
    requestOptionalCommerceRoot(resolverFailure, "brands", {}),
    /Brand resolver failed/,
  );
});

test("strict compatibility error handling preserves every GraphQL error message", () => {
  assert.throws(
    () => assertNoCommerceGraphqlErrors([
      { message: "First failure" },
      { message: "Second failure" },
    ]),
    /First failure; Second failure/,
  );
});

test("each fallback advance in the compatibility query chain increments the retry counter", async () => {
  resetCompatibilityRetryCountForTests();
  const request: CommerceGraphqlRequester = async <T>(query: string) => {
    if (query === "core") return { data: { archive: { products: ["core product"] } } as T };
    return {
      data: null,
      errors: [{ message: 'Unknown type "LanguageCodeFilterEnum".' }],
    };
  };

  const result = await requestCommerceWithFallbackChain<{ archive: { products: string[] } }>(
    request,
    ["localized", "core-ish", "core"],
    {},
    isMissingProductOptionalFieldSchemaError,
  );

  assert.deepEqual(result, { archive: { products: ["core product"] } });
  // Two advances were needed: localized -> core-ish, then core-ish -> core.
  assert.equal(getCompatibilityRetryCount(), 2);
});

test("a compatibility chain that succeeds on the first query never increments the retry counter", async () => {
  resetCompatibilityRetryCountForTests();
  const request: CommerceGraphqlRequester = async <T>() => ({ data: { archive: { products: [] } } as T });

  await requestCommerceWithFallbackChain<{ archive: { products: string[] } }>(
    request,
    ["primary", "fallback"],
    {},
    isMissingProductOptionalFieldSchemaError,
  );

  assert.equal(getCompatibilityRetryCount(), 0);
});

test("a scoped catalog compatibility retry increments the counter once", async () => {
  resetCompatibilityRetryCountForTests();
  type Catalog = { products: { nodes: string[] } | null };
  const request: CommerceGraphqlRequester = async <T>(query: string) => {
    if (query === "localized with brands") {
      return { data: null, errors: [{ message: 'Cannot query field "productBrands" on type "Product".' }] };
    }
    return { data: { products: { nodes: ["English product"] } } as T };
  };

  const result = await requestCatalogWithFallback<Catalog>(
    request,
    "localized with brands",
    {},
    [{ field: "products", query: "unscoped products" }],
    isMissingProductOptionalFieldSchemaError,
    false,
    "localized without brands",
  );

  assert.equal(result.usesCompatibilityFallback, false);
  assert.equal(getCompatibilityRetryCount(), 1);
});

test("falling all the way back to the compatible catalog increments the retry counter once more", async () => {
  resetCompatibilityRetryCountForTests();
  type Catalog = { products: { nodes: string[] } | null; productCategories: { nodes: string[] } | null };
  const request: CommerceGraphqlRequester = async <T>(query: string) => {
    if (query === "primary") {
      return {
        data: null,
        errors: [
          { message: 'Unknown type "LanguageCodeFilterEnum".' },
          { message: 'Field "language" is not defined by type "RootQueryToProductConnectionWhereArgs".' },
        ],
      };
    }
    const field = query as keyof Catalog;
    return { data: { [field]: { nodes: [query] } } as T };
  };

  const result = await requestCatalogWithFallback<Catalog>(
    request,
    "primary",
    {},
    [
      { field: "products", query: "products" },
      { field: "productCategories", query: "productCategories" },
    ],
    isMissingProductOptionalFieldSchemaError,
  );

  assert.equal(result.usesCompatibilityFallback, true);
  assert.equal(getCompatibilityRetryCount(), 1);
});
