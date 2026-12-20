import assert from "node:assert/strict";
import test from "node:test";
import { artifactPostSeed, loadArtifactPostSeed } from "./artifactPostHydration.mjs";

const route = "/blog/example/";
const artifact = {
  entries: [{
    cacheKey: "artifact-route:v1:/blog/example",
    value: { postType: "post", databaseId: 42, modified: "2026-03-05T12:00:00+00:00" },
  }],
};
const seed = {
  schemaVersion: 1,
  entries: [{
    cacheKey: "post:/example/",
    value: { databaseId: 42, modified: "2026-03-05T12:00:00Z", title: "Complete post" },
    dependencies: ["route:/blog/example"],
  }],
};

test("only matching public artifact posts use the complete build seed", () => {
  const result = artifactPostSeed(artifact, seed, route);
  assert.equal(result.entries[0].value.title, "Complete post");
  assert.deepEqual(result.entries[1], {
    cacheKey: "content-node:v3:/blog/example/",
    value: { type: "Post" },
    dependencies: ["route:/blog/example"],
  });
  assert.equal(artifactPostSeed(artifact, seed, "/blog/another/"), null);
  assert.equal(artifactPostSeed(artifact, { ...seed, entries: [{ ...seed.entries[0], value: { ...seed.entries[0].value, databaseId: 43 } }] }, route), null);
  assert.equal(artifactPostSeed(artifact, { ...seed, entries: [{ ...seed.entries[0], value: { ...seed.entries[0].value, modified: "2026-03-05T12:01:00Z" } }] }, route), null);
  assert.equal(artifactPostSeed(artifact, { ...seed, entries: [{ ...seed.entries[0], value: { ...seed.entries[0].value, modified: null } }] }, route), null);
  const localArtifact = { entries: [{ ...artifact.entries[0], value: { ...artifact.entries[0].value, modifiedLocal: "2026-03-05T13:00:00" } }] };
  const localSeed = { ...seed, entries: [{ ...seed.entries[0], value: { ...seed.entries[0].value, modified: "2026-03-05T13:00:00" } }] };
  assert.ok(artifactPostSeed(localArtifact, localSeed, route));
  assert.equal(artifactPostSeed(artifact, localSeed, route), null);
  assert.equal(artifactPostSeed(localArtifact, { ...seed, entries: [{ ...seed.entries[0], value: { ...seed.entries[0].value, modified: "2026-03-05T12:59:59" } }] }, route), null);
  assert.equal(artifactPostSeed({ entries: [{ ...artifact.entries[0], value: { ...artifact.entries[0].value, postType: "page" } }] }, seed, route), null);
});

test("loads a bounded same-origin asset and falls back when a route has no seed", async () => {
  const requests = [];
  const fetcher = async (url) => {
    requests.push(url);
    return { ok: true, json: async () => requests.length === 1
      ? { "/blog/example": "/assets/storefront-hydration-route-en-123456abcdef-1234567890abcdef.json" }
      : seed };
  };
  assert.ok(await loadArtifactPostSeed(route, artifact, fetcher));
  assert.equal(requests.length, 2);
  assert.equal(await loadArtifactPostSeed("/missing/", artifact, async () => ({ status: 404, ok: false })), null);
  await assert.rejects(loadArtifactPostSeed(route, artifact, async () => ({
    ok: true, json: async () => ({ "/blog/example": "/assets/../../private" }),
  })), /invalid asset path/);
  await assert.rejects(loadArtifactPostSeed(route, artifact, async (url) => url.endsWith("storefront-post-hydration.json")
    ? { ok: true, json: async () => ({ "/blog/example": "/assets/storefront-hydration-route-en-123456abcdef-1234567890abcdef.json" }) }
    : { ok: false, status: 503 }), /HTTP 503/);
});
