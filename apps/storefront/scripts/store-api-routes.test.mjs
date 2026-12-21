import assert from "node:assert/strict";
import test from "node:test";
import { discoverStoreApiBrandRouteNodes, discoverStoreApiProductRouteNodes } from "./store-api-routes.mjs";
import { cmsRouteFromNode } from "./route-paths.mjs";

const backend = "https://cms.example.test/";
const product = (id) => ({
  id, name: `Product ${id}`, slug: `p${id}`, type: id === 101 ? "external" : "simple",
  permalink: `${backend}sklep/p${id}/`,
  categories: [{ id: 2, name: "Category", slug: "category", link: `${backend}shop-category/nested/category/` }],
  tags: [{ id: 3, name: "Tag", slug: "tag", link: `${backend}shop-tag/tag/` }],
  brands: [{ id: 4, name: "Brand", slug: "brand", link: `${backend}marka/brand/` }],
});

test("product discovery paginates and retains custom product and taxonomy URLs", async () => {
  const pages = [];
  const nodes = await discoverStoreApiProductRouteNodes(backend, async (url) => {
    const page = Number(url.searchParams.get("page"));
    pages.push(page);
    assert.equal(url.searchParams.get("per_page"), "100");
    const data = page === 1 ? Array.from({ length: 100 }, (_, i) => product(i + 1)) : [product(101)];
    return Response.json(data, { headers: { "x-wp-totalpages": "2" } });
  });
  assert.deepEqual(pages, [1, 2]);
  assert.equal(nodes.filter(({ connectionName }) => connectionName === "contentNodes").length, 101);
  assert.equal(nodes.find(({ node }) => node.databaseId === 101).node.__typename, "ExternalProduct");
  assert.equal(nodes.find(({ node }) => node.__typename === "ProductBrand").node.uri, "/marka/brand/");
  assert.equal(nodes.find(({ node }) => node.__typename === "ProductCategory").node.uri, "/shop-category/nested/category/");
  assert.equal(nodes.filter(({ node }) => node.__typename === "ProductTag").length, 1);
  const entry = nodes.find(({ node }) => node.__typename === "ProductBrand");
  assert.deepEqual(cmsRouteFromNode(entry.node, entry.connectionName).storeApiTerm, {
    id: "store-api-term:4", databaseId: 4, name: "Brand", slug: "brand", uri: "/marka/brand/",
  });
});

test("brand discovery uses explicit permalinks and paginates independently", async () => {
  const nodes = await discoverStoreApiBrandRouteNodes(backend, async (url) => Response.json(
    [{ id: Number(url.searchParams.get("page")), name: "Brand", slug: "brand", permalink: `${backend}marka/${url.searchParams.get("page")}/` }],
    { headers: { "x-wp-totalpages": "2" } },
  ));
  assert.deepEqual(nodes.map(({ node }) => node.uri), ["/marka/1/", "/marka/2/"]);
});

test("discovery distinguishes missing endpoints, failures, and malformed pages", async () => {
  const missing = async () => new Response(null, { status: 404 });
  assert.deepEqual(await discoverStoreApiProductRouteNodes(backend, missing), []);
  assert.equal(await discoverStoreApiBrandRouteNodes(backend, missing), null);
  await assert.rejects(discoverStoreApiBrandRouteNodes(backend, async () => new Response(null, { status: 503 })), /503/);
  await assert.rejects(discoverStoreApiBrandRouteNodes(backend, async () => Response.json({})), /non-array/);
  await assert.rejects(discoverStoreApiBrandRouteNodes(backend, async () => Response.json([], {
    headers: { "x-wp-totalpages": "2" },
  })), /incomplete page/);
});

test("brand discovery does not invent a URL for invalid or missing permalinks", async () => {
  const nodes = await discoverStoreApiBrandRouteNodes(backend, async () => Response.json([
    { id: 1, name: "Missing", slug: "missing" },
    { id: 2, name: "Invalid", slug: "invalid", permalink: "javascript:alert(1)" },
    { id: 3, name: "Valid", slug: "valid", permalink: `${backend}marka/valid/` },
  ]));
  assert.deepEqual(nodes.map(({ node }) => node.uri), ["/marka/valid/"]);
});
