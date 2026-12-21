import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

const originalFetch = globalThis.fetch;
let request;
let server;
let searchStorefront;

before(async () => {
  globalThis.fetch = (...args) => request(...args);
  server = await createServer({
    root: new URL("../", import.meta.url).pathname,
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true },
    define: {
      "import.meta.env.VITE_GRAPHQL_ENDPOINT": JSON.stringify("https://cms.test/graphql"),
      "import.meta.env.VITE_BACKEND_PROFILE": JSON.stringify("full"),
      "import.meta.env.VITE_DEFAULT_LANGUAGE": JSON.stringify("pl"),
    },
  });
  ({ searchStorefront } = await server.ssrLoadModule("/src/lib/search.ts"));
});

after(async () => {
  globalThis.fetch = originalFetch;
  await server?.close();
});

const supplementary = {
  postCategories: { nodes: [] },
  postTags: { nodes: [] },
  productCategories: { nodes: [{ id: "c", name: "Oil", slug: "oil", uri: "/kategoria-produktu/oil/" }] },
  productTags: { nodes: [] },
  productBrands: { nodes: [] },
  authors: { nodes: [] },
  communityTags: { nodes: [] },
  communityMembers: [],
};
const empty = { nodes: [] };

test("full storefront combines title results with supplemental taxonomy search in parallel", async () => {
  const calls = [];
  request = async (input, init) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname === "/wp-json/funkycommerce/v1/title-search") {
      assert.equal(url.searchParams.get("search"), "olive");
      assert.equal(url.searchParams.get("language"), "pl");
      return Response.json({
        products: { nodes: [{ id: "p", title: "Olive Oil", slug: "olive-oil", uri: "/sklep/olive-oil/" }] },
        posts: empty, pages: empty, communityPosts: empty,
      });
    }
    const { query } = JSON.parse(init.body);
    assert.doesNotMatch(query, /^\s*(products|posts|pages|communityPosts)\(/m);
    assert.match(query, /productCategories\(/);
    return Response.json({ data: supplementary });
  };
  const results = await searchStorefront("olive", "PL", "pl");
  assert.deepEqual(results.map(({ href }) => href), ["/sklep/olive-oil/", "/kategoria-produktu/oil/"]);
  assert.equal(calls.length, 2);
});

test("backend title-search errors retain supplemental results", async () => {
  request = async (input) => new URL(String(input)).pathname.endsWith("title-search")
    ? new Response(null, { status: 503 })
    : Response.json({ data: supplementary });
  const results = await searchStorefront("failure", "PL", "pl");
  assert.equal(results[0].href, "/kategoria-produktu/oil/");
});

test("supplement errors retain title results and simultaneous errors reject", async () => {
  request = async (input) => new URL(String(input)).pathname.endsWith("title-search")
    ? Response.json({ products: { nodes: [{ id: "p", title: "Test", slug: "test", uri: "/sklep/test/" }] }, posts: empty, pages: empty, communityPosts: empty })
    : Response.json({ errors: [{ message: "GraphQL unavailable" }] });
  assert.equal((await searchStorefront("partial", "PL", "pl"))[0].href, "/sklep/test/");
  request = async (input) => new URL(String(input)).pathname.endsWith("title-search")
    ? new Response(null, { status: 503 })
    : Response.json({ errors: [{ message: "GraphQL unavailable" }] });
  await assert.rejects(searchStorefront("bothfail", "PL", "pl"), /Content and supplemental search failed/);
});
test("missing optional GraphQL roots do not remove title search or supported taxonomies", async () => {
  const operations = [];
  request = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("title-search")) {
      return Response.json({
        products: { nodes: [{ id: "p", title: "Test", slug: "test", uri: "/sklep/test/" }] },
        posts: empty, pages: empty, communityPosts: empty,
      });
    }
    const { query } = JSON.parse(init.body);
    operations.push(query);
    if (/^\s*productBrands\(/m.test(query)) {
      return Response.json({ errors: [{ message: 'Cannot query field "productBrands" on type "RootQuery".' }] });
    }
    return Response.json({ data: supplementary });
  };
  const results = await searchStorefront("optional", "PL", "pl");
  assert.equal(results[0].href, "/sklep/test/");
  assert.equal(operations.length, 2);
  assert.match(operations[1], /productCategories\(/);
  assert.doesNotMatch(operations[1], /^\s*(products|posts|pages|communityPosts|productBrands)\(/m);
});

test("old themes fall back to the full legacy query even if supplemental query fails", async () => {
  const operations = [];
  request = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("title-search")) return Response.json({ code: "rest_no_route" }, { status: 404 });
    const { query } = JSON.parse(init.body);
    operations.push(query);
    if (!/^\s*products\(/m.test(query)) return Response.json({ errors: [{ message: "Supplement unavailable" }] });
    return Response.json({ data: {
      ...supplementary,
      products: { nodes: [{ id: "p", name: "Legacy product", slug: "legacy", uri: "/sklep/legacy/" }] },
      posts: empty, pages: empty, communityPosts: empty,
    } });
  };
  const results = await searchStorefront("legacy", "PL", "pl");
  assert.equal(results[0].href, "/sklep/legacy/");
  assert.equal(operations.length, 2);
});
