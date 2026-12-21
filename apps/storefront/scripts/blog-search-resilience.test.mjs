import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

const originalFetch = globalThis.fetch;
let request;
let server;
let search;

before(async () => {
  globalThis.fetch = (...args) => request(...args);
  server = await createServer({
    root: new URL("../", import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
    define: {
      "import.meta.env.VITE_GRAPHQL_ENDPOINT": JSON.stringify("https://cms.test/graphql"),
      "import.meta.env.VITE_BACKEND_PROFILE": JSON.stringify("blog"),
      "import.meta.env.VITE_DEFAULT_LANGUAGE": JSON.stringify("pl"),
    },
  });
  ({ searchStorefront: search } = await server.ssrLoadModule("/src/lib/search.ts"));
});

after(async () => {
  globalThis.fetch = originalFetch;
  await server?.close();
});

const title = { posts: { nodes: [{ id: "p", title: "Test", slug: "test", uri: "/test/" }] }, pages: { nodes: [] } };
const term = [{ id: 1, name: "Test", slug: "test", link: "https://cms.test/category/test/" }];

test("blog search retains either successful source and rejects when both fail", async () => {
  request = async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("title-search")) return new Response(null, { status: 503 });
    return Response.json(path.endsWith("categories") ? term : []);
  };
  assert.equal((await search("blog-title-fails", "PL", "pl"))[0].href, "/category/test/");
  request = async (input) => new URL(String(input)).pathname.endsWith("title-search")
    ? Response.json(title) : new Response(null, { status: 503 });
  assert.equal((await search("blog-terms-fail", "PL", "pl"))[0].href, "/blog/test");
  request = async () => new Response(null, { status: 503 });
  await assert.rejects(search("blog-both-fail", "PL", "pl"), /Content and taxonomy search failed/);
});

test("blog search returns empty successful results and retains terms when legacy search fails", async () => {
  request = async (input) => new URL(String(input)).pathname.endsWith("title-search")
    ? Response.json({ posts: { nodes: [] }, pages: { nodes: [] } }) : new Response(null, { status: 503 });
  assert.deepEqual(await search("blog-empty", "PL", "pl"), []);
  request = async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("title-search")) return Response.json({ code: "rest_no_route" }, { status: 404 });
    if (path.endsWith("posts")) return new Response(null, { status: 503 });
    return Response.json(path.endsWith("categories") ? term : []);
  };
  assert.equal((await search("blog-legacy-fails", "PL", "pl"))[0].href, "/category/test/");
});
