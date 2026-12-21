import assert from "node:assert/strict";
import test from "node:test";
import { createTitleSearchClient } from "./titleSearch.ts";
import { mapStorefrontSearchResults } from "./searchMapping.ts";

const response = {
  products: { nodes: [{ id: "product:1", title: "Oil", slug: "oil", uri: "/sklep/oil/" }] },
  posts: { nodes: [] },
  pages: { nodes: [] },
  communityPosts: { nodes: [] },
};

test("title search sends a bounded query and preserves custom product paths", async () => {
  const search = createTitleSearchClient("https://cms.test/sub/wp-json/funkycommerce/v1/title-search", async (input) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get("search"), "Oil");
    assert.equal(url.searchParams.get("language"), "pl");
    assert.equal(url.searchParams.get("scope"), "all");
    return Response.json(response);
  });
  const data = await search("Oil", "PL", "all");
  assert.ok(data);
  assert.equal(mapStorefrontSearchResults(data, "Oil", "pl")[0].href, "/sklep/oil/");
});

test("only a genuine missing endpoint triggers the cached legacy fallback", async () => {
  let calls = 0;
  const search = createTitleSearchClient("https://cms.test/title-search", async () => {
    calls += 1;
    return Response.json({ code: "rest_no_route" }, { status: 404 });
  });
  assert.equal(await search("Oil", "PL", "all"), null);
  assert.equal(await search("Oil", "PL", "all"), null);
  assert.equal(calls, 1);
  const other404 = createTitleSearchClient("https://cms.test/title-search", async () =>
    Response.json({ code: "other" }, { status: 404 }));
  await assert.rejects(other404("Oil", "PL", "all"), /404/);
  const failure = createTitleSearchClient("https://cms.test/title-search", async () => new Response(null, { status: 503 }));
  await assert.rejects(failure("Oil", "PL", "all"), /503/);
});

test("title search rejects invalid response shapes and unsafe paths", async () => {
  const malformed = createTitleSearchClient("https://cms.test/title-search", async () => Response.json({ posts: [] }));
  await assert.rejects(malformed("Oil", "PL", "all"), /invalid posts/);
  const unsafe = createTitleSearchClient("https://cms.test/title-search", async () => Response.json({
    ...response, products: { nodes: [{ id: "p", title: "Oil", slug: "oil", uri: "/\\evil.test/" }] },
  }));
  await assert.rejects(unsafe("Oil", "PL", "all"), /invalid products/);
});

test("blog scope accepts the content-only endpoint response", async () => {
  const search = createTitleSearchClient("https://cms.test/title-search", async () =>
    Response.json({ posts: response.posts, pages: response.pages }));
  assert.deepEqual(await search("Oil", "EN", "blog"), { posts: response.posts, pages: response.pages });
});
