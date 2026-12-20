import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  matchArtifactSnapshotEnvelope as matchEnvelope,
  type ArtifactSnapshotBinding,
  type ArtifactSnapshotKind,
} from "./artifactSnapshot.ts";

const identity = {
  siteKey: "example",
  locale: "en",
  route: "/shop/shirt",
  shellVersion: "shell-1",
  variant: "public" as const,
};
const cacheKey = "product:shirt";
const product = { databaseId: 42, card: {}, gallery: [] };

const matchArtifactSnapshotEnvelope = (
  ...args: Parameters<typeof matchEnvelope> extends [...infer P, unknown] ? P : never
) => matchEnvelope(...args, () => true);

function fixture(kind: ArtifactSnapshotKind = "product") {
  const key = kind === "product"
    ? cacheKey
    : kind.startsWith("product-")
      ? `${kind}:v3:URI:/shop/shirt/:en`
      : `${kind}-archive:URI:/shop/shirt/:en`;
  const value = kind === "product" ? product : {
    databaseId: 42,
    taxonomy: kind.split("-")[1],
    ...(kind.startsWith("product-") ? { products: [] } : { posts: [] }),
  };
  const serialized = JSON.stringify({
    schemaVersion: 1,
    shellVersion: identity.shellVersion,
    contentRevision: 0,
    generatedAt: "2026-01-01T00:00:00Z",
    expiresAt: "2099-01-01T00:00:00Z",
    entries: [
      { cacheKey: key, value, dependencies: ["route:/shop/shirt"] },
      { cacheKey: "product:unrelated", value: { databaseId: 99 }, dependencies: [] },
    ],
  });
  const binding: ArtifactSnapshotBinding = {
    schemaVersion: 1,
    identity,
    kind,
    entityId: 42,
    cacheKey: key,
    snapshotId: "a".repeat(32),
    seedDigest: `sha256:${createHash("sha256").update(serialized).digest("hex")}`,
  };
  return { binding, serialized, key };
}

test("matches each supported kind and returns only the selected entry", async () => {
  for (const kind of ["product", "product-category", "product-tag", "product-brand", "post-category", "post-tag"] as const) {
    const { binding, serialized, key } = fixture(kind);
    const result = await matchArtifactSnapshotEnvelope(binding, binding, identity, kind, 42, key, serialized);
    assert.equal(result?.entries.length, 1, kind);
    assert.equal(result?.entries[0].cacheKey, key, kind);
  }
});

test("rejects cross-site, locale, route, shell, variant, type, entity, and key mismatches", async () => {
  const { binding, serialized } = fixture();
  for (const changed of [
    { siteKey: "other" },
    { locale: "pl" },
    { route: "/shop/another" },
    { shellVersion: "shell-2" },
    { variant: "private" },
  ]) {
    const other = { ...binding, identity: { ...identity, ...changed } };
    assert.equal(await matchArtifactSnapshotEnvelope(binding, other, identity, "product", 42, cacheKey, serialized), null);
    assert.equal(await matchArtifactSnapshotEnvelope(other, other, identity, "product", 42, cacheKey, serialized), null);
  }
  assert.equal(await matchArtifactSnapshotEnvelope(binding, binding, identity, "product-tag", 42, cacheKey, serialized), null);
  assert.equal(await matchArtifactSnapshotEnvelope(binding, binding, identity, "product", 43, cacheKey, serialized), null);
  assert.equal(await matchArtifactSnapshotEnvelope(binding, binding, identity, "product", 42, "product:other", serialized), null);
  assert.equal(await matchArtifactSnapshotEnvelope(binding, { ...binding, entityId: 43 }, identity, "product", 42, cacheKey, serialized), null);
});

test("rejects changed snapshot IDs, seed bytes, missing metadata, and old schemas", async () => {
  const { binding, serialized } = fixture();
  assert.equal(await matchArtifactSnapshotEnvelope(binding, { ...binding, snapshotId: "b".repeat(32) }, identity, "product", 42, cacheKey, serialized), null);
  assert.equal(await matchArtifactSnapshotEnvelope(binding, binding, identity, "product", 42, cacheKey, `${serialized} `), null);
  assert.equal(await matchArtifactSnapshotEnvelope(binding, binding, identity, "product", 42, cacheKey, "{"), null);
  assert.equal(await matchArtifactSnapshotEnvelope(null, binding, identity, "product", 42, cacheKey, serialized), null);
  assert.equal(await matchArtifactSnapshotEnvelope({ ...binding, schemaVersion: 2 }, binding, identity, "product", 42, cacheKey, serialized), null);
  assert.equal(await matchArtifactSnapshotEnvelope({ ...binding, snapshotId: "" }, binding, identity, "product", 42, cacheKey, serialized), null);
});

test("requires a caller-provided full model validator", async () => {
  const { binding, serialized } = fixture();
  assert.equal(await Reflect.apply(matchEnvelope, undefined, [binding, binding, identity, "product", 42, cacheKey, serialized]), null);
  assert.equal(await matchEnvelope(binding, binding, identity, "product", 42, cacheKey, serialized, () => false), null);
  let observedKind: string | null = null;
  assert.ok(await matchEnvelope(binding, binding, identity, "product", 42, cacheKey, serialized, (value, kind) => {
    observedKind = kind;
    return value !== null && typeof value === "object" && "databaseId" in value;
  }));
  assert.equal(observedKind, "product");
});

test("rejects invalid or expired payloads even when their bytes match", async () => {
  const { binding, serialized } = fixture("product-category");
  const payload = JSON.parse(serialized);
  for (const mutate of [
    (value: typeof payload) => { value.entries[0].value.databaseId = 43; },
    (value: typeof payload) => { value.entries[0].value.taxonomy = "tag"; },
    (value: typeof payload) => { value.entries[0].value.products = null; },
    (value: typeof payload) => { value.entries[0].value.enrichmentIncomplete = true; },
    (value: typeof payload) => { value.shellVersion = "another"; },
    (value: typeof payload) => { value.generatedAt = "2020-01-01T00:00:00Z"; value.expiresAt = "2021-01-01T00:00:00Z"; },
    (value: typeof payload) => { value.entries.push(value.entries[0]); },
  ]) {
    const changed = structuredClone(payload);
    mutate(changed);
    const text = JSON.stringify(changed);
    const changedBinding = { ...binding, seedDigest: `sha256:${createHash("sha256").update(text).digest("hex")}` };
    assert.equal(await matchArtifactSnapshotEnvelope(changedBinding, changedBinding, identity, "product-category", 42, binding.cacheKey, text), null);
  }
});
