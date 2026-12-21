import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

let server;
let dom;
let blog;
let authors;
let posts;
let commerce;
let localizedAuthorBios;
let community;
const originalFetch = globalThis.fetch;

before(async () => {
  dom = new JSDOM("<main></main>", { url: "https://storefront.test/" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, DOMParser: dom.window.DOMParser });
  globalThis.fetch = async (input) => {
    assert.equal(new URL(String(input)).pathname, "/wp-json/");
    return Response.json({ routes: {
      "/wc/store/v1/products": { methods: ["GET"] },
      "/wc/store/v1/products/reviews": { methods: ["GET"] },
    } });
  };
  server = await createServer({
    root: new URL("../", import.meta.url).pathname,
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true },
    define: {
      "import.meta.env.VITE_GRAPHQL_ENDPOINT": JSON.stringify("https://cms.test/graphql"),
      "import.meta.env.VITE_BACKEND_PROFILE": JSON.stringify("full"),
    },
  });
  [blog, authors, posts, commerce, localizedAuthorBios, community] = await Promise.all([
    server.ssrLoadModule("/src/lib/blog.ts"),
    server.ssrLoadModule("/src/lib/authors.ts"),
    server.ssrLoadModule("/src/lib/postArchives.ts"),
    server.ssrLoadModule("/src/lib/commerce.ts"),
    server.ssrLoadModule("/src/lib/localizedAuthorBios.ts"),
    server.ssrLoadModule("/src/lib/community.ts"),
  ]);
});

after(async () => {
  globalThis.fetch = originalFetch;
  await server?.close();
  dom?.window.close();
});

const rawPosts = Array.from({ length: 203 }, (_, index) => ({
  id: `post-${index}`, databaseId: index + 1, slug: `post-${index}`, uri: `/post-${index}/`,
  title: `Post ${index}`, date: "2026-01-01", content: "", excerpt: "",
  language: { code: index % 5 === 0 ? "PL" : "EN" },
  author: { node: { id: "author", name: "Alice", slug: index % 7 === 0 ? "bob" : "alice", uri: "/author/alice/" } },
}));
const rawProducts = Array.from({ length: 203 }, (_, index) => ({
  __typename: "SimpleProduct", id: `product-${index}`, databaseId: index + 1,
  slug: `product-${index}`, uri: `/product/product-${index}/`, name: `Product ${index}`,
  engagementRating: { average: null, count: 0, guestCount: 0, authoredCount: 0, histogram: [0, 0, 0, 0, 0] },
}));

function transport(graphql, rest = () => [], reviews = () => []) {
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (init?.method === "POST") {
      const operation = JSON.parse(init.body);
      calls.push(operation);
      return Response.json(graphql(operation));
    }
    const isReview = url.pathname === "/wp-json/wc/store/v1/products/reviews";
    assert.ok(isReview || url.pathname === "/wp-json/wc/store/v1/products");
    const all = isReview ? reviews() : rest(url);
    if (!isReview && url.searchParams.has("slug")) {
      return Response.json(all.filter((product) => product.slug === url.searchParams.get("slug")));
    }
    assert.equal(url.searchParams.get("per_page"), "100");
    const page = Number(url.searchParams.get("page"));
    const productId = url.searchParams.get("product_id");
    const filtered = isReview && productId ? all.filter((review) => review.product_id === Number(productId)) : all;
    calls.push({ restPage: page, isReview, productId, categoryId: url.searchParams.get("category") });
    return Response.json(filtered.slice((page - 1) * 100, page * 100), {
      headers: { "x-wp-totalpages": String(Math.ceil(filtered.length / 100)) },
    });
  };
  return calls;
}

function connection(nodes, { query, variables }) {
  assert.match(query, /(?:posts|products)\(first: \$first, after: \$after/);
  assert.equal(variables.first, 100);
  const start = variables.after ? Number(variables.after.slice("cursor:".length)) : 0;
  const end = start + variables.first;
  return { nodes: nodes.slice(start, end), pageInfo: { hasNextPage: end < nodes.length, endCursor: `cursor:${end}` } };
}

test("blog indexes fetch every transport page before applying language filtering", async () => {
  const calls = transport((operation) => ({ data: { posts: connection(rawPosts, operation) } }));
  const result = await blog.getBlogData("en", "EN");
  assert.equal(result.posts.length, rawPosts.filter((post) => post.language.code === "EN").length);
  assert.equal(result.posts.at(-1).id, "post-202");
  assert.equal(result.hasMorePosts, false);
  assert.deepEqual(calls.map(({ variables }) => variables.after), [null, "cursor:100", "cursor:200"]);
});

test("post taxonomy archives keep posts beyond the first transport batch", async () => {
  const calls = transport((operation) => ({ data: {
    archive: { id: "category", name: "News", language: { code: "EN" }, posts: connection(rawPosts, operation) },
    terms: { nodes: [{ id: "category", name: "News", slug: "news", language: { code: "EN" } }] },
  } }));
  const result = await posts.getPostTaxonomyArchive("category", "news", "SLUG", "en");
  assert.equal(result.posts.length, rawPosts.filter((post) => post.language.code === "EN").length);
  assert.equal(result.posts.at(-1).id, "post-202");
  assert.equal(result.hasMorePosts, false);
  assert.equal(calls.length, 3);
});

test("author compatibility retries preserve cursors and client-side author/language filtering", async () => {
  const calls = transport((operation) => {
    if (operation.query.includes("StorefrontLocalizedAuthorBios")) {
      return { data: { user1: { storefrontDescription: "English bio" } } };
    }
    if (operation.query.includes("authorName: $authorName")) {
      return { data: null, errors: [{ message: "Cannot access offset of type string on string" }] };
    }
    return { data: {
      user: { id: "author", databaseId: 1, slug: "alice", name: "Alice" },
      posts: connection(rawPosts, operation),
    } };
  });
  const result = await authors.getAuthorArchive("alice", "EN", "en", ["en", "pl"]);
  assert.equal(result.bio, "English bio");
  assert.deepEqual(result.posts.map(({ id }) => id), rawPosts
    .filter((post) => post.author.node.slug === "alice" && post.language.code === "EN").map(({ id }) => id));
  assert.deepEqual(calls.filter(({ query }) => query.includes("StorefrontAuthorArchive") && !query.includes("authorName: $authorName"))
    .map(({ variables }) => variables.after), [null, "cursor:100", "cursor:200"]);
});

test("blog authors use requested translated biographies and retain post counts", async () => {
  const post = {
    ...rawPosts[1],
    author: { node: { id: "author", databaseId: 7, name: "Alice", slug: "alice", uri: "/author/alice/", description: "Polish bio" } },
  };
  const calls = transport((operation) => {
    if (operation.query.includes("StorefrontLocalizedAuthorBios")) {
      assert.equal(operation.variables.language, "en");
      return { data: { user7: { storefrontDescription: "English bio" } } };
    }
    return { data: { posts: connection([post, post], operation) } };
  });
  const result = await blog.getBlogData("en", "EN");
  assert.equal(result.authors[0].bio, "English bio");
  assert.equal(result.authors[0].postCount, 2);
  assert.equal(calls.filter(({ query }) => query.includes("StorefrontLocalizedAuthorBios")).length, 1);
});

test("localized biographies batch requests and fall back only for missing schema fields", async () => {
  const requests = [];
  const request = async (query, variables) => {
    requests.push({ query, variables });
    const ids = [...query.matchAll(/user(\d+): user/g)].map((match) => Number(match[1]));
    return { data: Object.fromEntries(ids.map((id) => [`user${id}`, { storefrontDescription: `English ${id}` }])) };
  };
  const ids = Array.from({ length: 41 }, (_, index) => index + 1);
  const bios = await localizedAuthorBios.getLocalizedAuthorBios([...ids, 1, 0], "EN", undefined, request);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].variables.language, "en");
  assert.equal(bios.get(41), "English 41");
  const unsupported = await localizedAuthorBios.getLocalizedAuthorBios([1], "en", undefined, async () => ({
    errors: [{ message: 'Cannot query field "storefrontDescription" on type "User".' }],
  }));
  assert.equal(unsupported.size, 0);
  await assert.rejects(() => localizedAuthorBios.getLocalizedAuthorBios([1], "en", undefined, async () => ({
    errors: [{ message: "Backend unavailable" }],
  })), /Backend unavailable/);
});

test("community members receive public translated biographies without querying private members", async () => {
  const member = (databaseId, isPublic) => ({
    databaseId, name: `Member ${databaseId}`, nicename: `member${databaseId}`,
    communityHandle: `member${databaseId}`, description: "Polish bio",
    avatar: null, communityRole: "creator", communityProfilePublic: isPublic,
  });
  const calls = transport((operation) => {
    if (operation.query.includes("StorefrontCommunityFeatureFlag")) {
      return { data: { communityProfilesPublicEnabled: true, communityFollowersEnabled: true } };
    }
    if (operation.query.includes("StorefrontCommunityMembers")) {
      return { data: { communityMembers: [member(7, true), member(8, false)] } };
    }
    if (operation.query.includes("StorefrontLocalizedAuthorBios")) {
      assert.equal(operation.variables.language, "en");
      assert.match(operation.query, /user7:/);
      assert.doesNotMatch(operation.query, /user8:/);
      return { data: { user7: { storefrontDescription: "English bio" } } };
    }
    if (operation.query.includes("StorefrontCommunity(")) {
      return { data: { communityPosts: { nodes: [], pageInfo: { hasNextPage: false } }, marketplaceProducts: [], viewerMarketplaceProducts: [] } };
    }
    assert.fail(`Unexpected query: ${operation.query}`);
  });
  const result = await community.getCommunityData("en", "EN");
  assert.equal(result.members.find(({ databaseId }) => databaseId === 7).bio, "English bio");
  assert.equal(result.members.find(({ databaseId }) => databaseId === 8).bio, "Polish bio");
  assert.equal(calls.filter(({ query }) => query.includes("StorefrontLocalizedAuthorBios")).length, 1);
});

for (const compatible of [false, true]) {
  test(`product catalogs retain all pages with ${compatible ? "compatible" : "primary"} GraphQL queries`, async () => {
    const calls = transport((operation) => {
      const { query } = operation;
      if (compatible && query.includes("query StorefrontCommerceCatalog(")) {
        return { data: null, errors: [{ message: 'Cannot query field "language" on type "Product".' }] };
      }
      if (query.includes("products(first:")) return { data: { products: connection(rawProducts, operation) } };
      if (query.includes("productCategories(first:")) return { data: { productCategories: { nodes: [] } } };
      if (query.includes("productBrands(first:")) return { data: { productBrands: { nodes: [] } } };
      if (query.includes("productTags(first:")) return { data: { productTags: { nodes: [] } } };
      if (query.includes("reviews: comments(")) return { data: { reviews: { nodes: [] } } };
      assert.fail(`Unexpected query: ${query}`);
    });
    const result = await commerce.getCommerceCatalog("en", "EN", ["en", "pl"]);
    assert.equal(result.products.length, 203);
    assert.equal(result.products.at(-1).id, "product-202");
    assert.equal(result.hasMoreProducts, false);
    assert.deepEqual(calls.filter(({ query }) => query?.includes("products(first:")
      && (!compatible || query.includes("CatalogCompatibleProducts")))
      .map(({ variables }) => variables.after), [null, "cursor:100", "cursor:200"]);
  });
}

test("localized product taxonomy cursors never switch to the unscoped connection on an empty last page", async () => {
  const calls = transport(({ variables }) => ({ data: {
    archive: {
      id: "brand", name: "Brand", language: { code: "EN" },
      products: { nodes: [rawProducts[202]], pageInfo: { hasNextPage: true, endCursor: "wrong-stream" } },
    },
    localizedProducts: variables.after
      ? { nodes: [], pageInfo: { hasNextPage: false } }
      : { nodes: rawProducts.slice(0, 100), pageInfo: { hasNextPage: true, endCursor: "localized:100" } },
  } }));
  const result = await commerce.getProductArchive("brand", "brand", "SLUG", "en", "EN");
  assert.equal(result.products.length, 100);
  assert.equal(result.hasMoreProducts, false);
  assert.deepEqual(calls.filter(({ query }) => query).map(({ variables }) => variables.after), [null, "localized:100"]);
});

test("Store API taxonomy fallback paginates beyond 100 products and includes the partial final page", async () => {
  const catalog = Array.from({ length: 125 }, (_, index) => ({
    id: index + 1, name: `Product ${index + 1}`, slug: `product-${index + 1}`,
    permalink: `https://cms.test/product/product-${index + 1}/`,
    categories: [{ id: 1, name: "News", slug: "news" }],
  }));
  const calls = transport(() => ({ data: { archive: null } }), () => catalog);
  const result = await commerce.getProductArchive("category", "news", "SLUG", "en", "EN");
  assert.equal(result.products.length, 125);
  assert.equal(result.products.at(-1).id, "store-api-product:125");
  assert.equal(result.hasMoreProducts, false);
  assert.deepEqual(calls.filter(({ restPage }) => restPage).map(({ restPage }) => restPage), [1, 2]);
});

const storeProducts = [
  {
    id: 1, name: "Polish product", slug: "polish", permalink: "https://cms.test/produkt/polish/",
    categories: [{ id: 10, name: "Default", slug: "default" }],
    brands: [{ id: 20, name: "Brand", slug: "brand", link: "https://cms.test/marka/brand/" }],
  },
  {
    id: 2, name: "English product", slug: "english", permalink: "https://cms.test/en/product/english/",
    categories: [{ id: 10, name: "Default", slug: "default" }],
    brands: [{ id: 20, name: "Brand", slug: "brand", link: "https://cms.test/marka/brand/" }],
  },
];
const storeReviews = [
  { id: 11, product_id: 1, product_name: "Polish product", product_permalink: storeProducts[0].permalink,
    reviewer: "Alice", review: "<p>Great &amp; fresh</p>", rating: 5, date_created: "2026-09-27" },
  { id: 12, product_id: 2, product_name: "English product", product_permalink: storeProducts[1].permalink,
    reviewer: "Bob", review: "<p>Nice</p>", rating: 4, date_created: "2026-09-28" },
];

test("Store API discovered brand seed uses its term ID and preserves the custom archive URL", async () => {
  const calls = transport(() => ({ data: { archive: null } }), (url) => {
    assert.equal(url.searchParams.get("brand"), "20");
    return [
      storeProducts[0],
      { ...storeProducts[1], brands: [{ id: 21, name: "Other", slug: "other" }] },
    ];
  });
  const result = await commerce.getProductArchive("brand", "/marka/brand/", "URI", "pl", "PL", ["pl"], {
    id: "store-api-term:20", databaseId: 20, name: "Brand", slug: "brand", uri: "/marka/brand/",
  });
  assert.equal(result.uri, "/marka/brand/");
  assert.deepEqual(result.products.map(({ databaseId }) => databaseId), [1]);
  assert.equal(calls.filter(({ restPage }) => restPage).length, 1);
});

test("missing WooGraphQL brand schema skips redundant identifier retries", async () => {
  const calls = transport(
    () => ({ errors: [{ message: 'Cannot query field "productBrand" on type "RootQuery".' }] }),
    (url) => {
      assert.equal(url.searchParams.get("brand"), "20");
      return [storeProducts[0]];
    },
  );
  const result = await commerce.getProductArchive("brand", "/marka/brand/", "URI", "pl", "PL", ["pl"], {
    id: "store-api-term:20", databaseId: 20, name: "Brand", slug: "brand", uri: "/marka/brand/",
  });
  assert.equal(result.products.length, 1);
  assert.equal(calls.filter(({ query }) => query).length, 1);
});

for (const taxonomy of ["category", "brand"]) {
  test(`empty WooGraphQL ${taxonomy} archive recovers assigned Store API products`, async () => {
    transport(() => ({ data: {
      archive: { id: "term", databaseId: taxonomy === "category" ? 10 : 20,
        slug: taxonomy === "category" ? "default" : "brand", name: "Term",
        products: { nodes: [], pageInfo: { hasNextPage: true, endCursor: null } } },
      siblings: { nodes: [] },
    } }), () => storeProducts);
    const result = await commerce.getProductArchive(taxonomy, taxonomy === "category" ? "default" : "brand", "SLUG", "pl", "PL", ["pl"]);
    assert.deepEqual(result.products.map(({ databaseId }) => databaseId), [1, 2]);
    assert.deepEqual(result.products[0].brandSlugs, ["brand"]);
  });
}

test("category archives use Store API category filtering even when products omit the default category", async () => {
  const catalog = Array.from({ length: 125 }, (_, index) => ({
    id: index + 1, name: `Product ${index + 1}`, slug: `product-${index + 1}`,
    permalink: `https://cms.test/produkt/product-${index + 1}/`,
    categories: [{ id: 11, name: "Other", slug: "other" }],
  }));
  const calls = transport(() => ({ data: {
    archive: { id: "term", databaseId: 30, slug: "default", name: "Default", count: 125,
      products: { nodes: [], pageInfo: { hasNextPage: true, endCursor: null } } },
    siblings: { nodes: [] },
  } }), (url) => {
    assert.equal(url.searchParams.get("category"), "30");
    return catalog;
  });
  const result = await commerce.getProductArchive("category", "default", "SLUG", "pl", "PL", ["pl"]);
  assert.equal(result.products.length, 125);
  assert.equal(result.products.at(-1).databaseId, 125);
  assert.deepEqual(calls.filter(({ restPage }) => restPage).map(({ restPage, categoryId }) => [restPage, categoryId]), [[1, "30"], [2, "30"]]);
});

test("category API results still respect multilingual product paths", async () => {
  transport(() => ({ data: {
    archive: { id: "term", databaseId: 30, slug: "default", name: "Default",
      products: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
    siblings: { nodes: [] },
  } }), (url) => {
    assert.equal(url.searchParams.get("category"), "30");
    return storeProducts;
  });
  const result = await commerce.getProductArchive("category", "default", "SLUG", "en", "EN", ["pl", "en"]);
  assert.deepEqual(result.products.map(({ databaseId }) => databaseId), [2]);
});

test("category enrichment retains GraphQL products and deduplicates filtered Store API results", async () => {
  transport(() => ({ data: {
    archive: { id: "term", databaseId: 30, slug: "default", name: "Default",
      products: { nodes: [rawProducts[0]], pageInfo: { hasNextPage: false, endCursor: null } } },
    siblings: { nodes: [] },
  } }), (url) => {
    assert.equal(url.searchParams.get("category"), "30");
    return storeProducts;
  });
  const result = await commerce.getProductArchive("category", "default", "SLUG", "pl", "PL", ["pl"]);
  assert.deepEqual(result.products.map(({ databaseId }) => databaseId), [1, 2]);
  assert.equal(result.products[0].id, "product-0");
});

test("Store API archive fallback respects multilingual product routes", async () => {
  transport(() => ({ data: { archive: null } }), () => storeProducts);
  const polish = await commerce.getProductArchive("brand", "brand", "SLUG", "pl", "PL", ["pl", "en"]);
  const english = await commerce.getProductArchive("brand", "brand", "SLUG", "en", "EN", ["pl", "en"]);
  assert.deepEqual(polish.products.map(({ databaseId }) => databaseId), [1]);
  assert.deepEqual(english.products.map(({ databaseId }) => databaseId), [2]);
});

test("Store API product fallback restores only that product's approved reviews and brands", async () => {
  const calls = transport(() => ({ data: { product: null } }), () => storeProducts, () => storeReviews);
  const result = await commerce.getProductByUriOrSlug("/produkt/polish/", "pl");
  assert.equal(result.languageCode, "pl");
  assert.deepEqual(result.brands.map(({ slug }) => slug), ["brand"]);
  assert.deepEqual(result.reviews.map(({ databaseId, content, rating }) => ({ databaseId, content, rating })), [
    { databaseId: 11, content: "Great & fresh", rating: 5 },
  ]);
  assert.equal(calls.find(({ isReview }) => isReview)?.productId, "1");
});

test("GraphQL product without reviews uses Store API without replacing product data", async () => {
  transport(() => ({ data: { product: {
    ...rawProducts[0], name: "GraphQL name",
    reviews: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
  } } }), () => storeProducts, () => storeReviews);
  const result = await commerce.getProductByUriOrSlug("polish", "en");
  assert.equal(result.name, "GraphQL name");
  assert.equal(result.languageCode, "en");
  assert.deepEqual(result.reviews.map(({ databaseId }) => databaseId), [11]);
});

test("catalog reviews use the Store API when GraphQL cannot resolve review products", async () => {
  transport(({ query, variables }) => {
    if (query.includes("CompatibleProducts")) return { data: { products: connection([], { query, variables }) } };
    if (query.includes("CompatibleCategories")) return { data: { productCategories: { nodes: [] } } };
    if (query.includes("CompatibleReviews")) return { data: { reviews: { nodes: [
      { id: "review", databaseId: 11, commentedOn: { node: null } },
    ] } } };
    if (query.includes("CatalogBrands")) return { data: { productBrands: { nodes: [] } } };
    if (query.includes("CatalogTags")) return { data: { productTags: { nodes: [] } } };
    assert.fail(`Unexpected query: ${query}`);
  }, () => storeProducts, () => storeReviews);
  const result = await commerce.getCommerceCatalog("pl", "PL", ["pl"]);
  assert.equal(result.languageCode, "pl");
  assert.deepEqual(result.reviews.map(({ databaseId, productTitle }) => ({ databaseId, productTitle })), [
    { databaseId: 11, productTitle: "Polish product" },
    { databaseId: 12, productTitle: "English product" },
  ]);
});

test("multilingual catalog review fallback excludes other language routes", async () => {
  transport(({ query, variables }) => {
    if (query.includes("query StorefrontCommerceCatalog(")) return { data: {
      products: connection([], { query, variables }),
      productCategories: { nodes: [] },
      reviews: { nodes: [] },
    } };
    if (query.includes("CatalogBrands")) return { data: { productBrands: { nodes: [] } } };
    if (query.includes("CatalogTags")) return { data: { productTags: { nodes: [] } } };
    assert.fail(`Unexpected query: ${query}`);
  }, () => storeProducts, () => storeReviews);
  const result = await commerce.getCommerceCatalog("en", "EN", ["pl", "en"]);
  assert.deepEqual(result.reviews.map(({ databaseId }) => databaseId), [12]);
});

test("existing GraphQL reviews remain authoritative without a Store API request", async () => {
  const calls = transport(() => ({ data: { product: {
    ...rawProducts[0],
    reviews: { nodes: [{ id: "review", databaseId: 99, content: "<p>Existing</p>",
      date: "2026-09-27", rating: 5, parentId: null, parentDatabaseId: null,
      author: { node: { name: "Author" } } }], pageInfo: { hasNextPage: false, endCursor: null } },
  } } }), () => storeProducts, () => storeReviews);
  const result = await commerce.getProductByUriOrSlug("polish", "pl");
  assert.deepEqual(result.reviews.map(({ databaseId }) => databaseId), [99]);
  assert.equal(calls.some(({ isReview }) => isReview), false);
});

test("review API failures leave product details available and report the failure", async () => {
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  try {
    transport(() => ({ data: { product: {
      ...rawProducts[0], name: "GraphQL name",
      reviews: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
    } } }), () => storeProducts, () => { throw new Error("Store API unavailable"); });
    const result = await commerce.getProductByUriOrSlug("polish", "pl");
    assert.equal(result.name, "GraphQL name");
    assert.deepEqual(result.reviews, []);
    assert.match(warnings[0][0], /Store API product reviews unavailable/);
    assert.match(warnings[0][1].message, /Store API unavailable/);
  } finally {
    console.warn = originalWarn;
  }
});

test("Store API review fallback reads every page for a product", async () => {
  const reviews = Array.from({ length: 101 }, (_, index) => ({
    ...storeReviews[0], id: index + 1,
  }));
  const calls = transport(() => ({ data: { product: null } }), () => storeProducts, () => reviews);
  const result = await commerce.getProductByUriOrSlug("polish", "pl");
  assert.equal(result.reviews.length, 101);
  assert.deepEqual(calls.filter(({ isReview }) => isReview).map(({ restPage }) => restPage), [1, 2]);
});

test("Store API archive enrichment failures preserve GraphQL products", async () => {
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  try {
    transport(() => ({ data: {
      archive: { id: "term", databaseId: 10, slug: "default", name: "Term",
        products: { nodes: [rawProducts[0]], pageInfo: { hasNextPage: false, endCursor: null } } },
      siblings: { nodes: [] },
    } }), () => { throw new Error("Store API unavailable"); });
    const result = await commerce.getProductArchive("category", "default", "SLUG", "pl", "PL", ["pl"]);
    assert.deepEqual(result.products.map(({ databaseId }) => databaseId), [1]);
    assert.equal(result.enrichmentIncomplete, true);
    assert.match(warnings[0][0], /preserving the GraphQL archive/);
  } finally {
    console.warn = originalWarn;
  }
});

test("archive reports an error rather than showing empty products after an API failure", async () => {
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    transport(() => ({ data: {
      archive: { id: "term", databaseId: 10, slug: "default", name: "Term", count: 9,
        products: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
      siblings: { nodes: [] },
    } }), () => { throw new Error("Store API unavailable"); });
    await assert.rejects(commerce.getProductArchive("category", "default", "SLUG", "pl", "PL", ["pl"]),
      /archive products could not be loaded/);
  } finally {
    console.warn = originalWarn;
  }
});

test("prerender marks incomplete archives instead of treating failures as complete", async () => {
  const originalWarn = console.warn;
  const browserWindow = globalThis.window;
  console.warn = () => {};
  try {
    delete globalThis.window;
    transport(() => ({ data: {
      archive: { id: "term", databaseId: 10, slug: "default", name: "Term", count: 9,
        products: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
      siblings: { nodes: [] },
    } }), () => { throw new Error("Store API unavailable"); });
    const result = await commerce.getProductArchive("category", "default", "SLUG", "pl", "PL", ["pl"]);
    assert.equal(result.enrichmentIncomplete, true);
    assert.equal(result.products.length, 0);
  } finally {
    globalThis.window = browserWindow;
    console.warn = originalWarn;
  }
});
