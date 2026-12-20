import {
  validateArtifactIdentity,
  validateStorefrontHydrationPayload,
  type ArtifactIdentity,
  type StorefrontHydrationPayloadV1,
} from "./artifactProtocol.ts";

export type ArtifactSnapshotKind =
  | "product"
  | "product-category"
  | "product-tag"
  | "product-brand"
  | "post-category"
  | "post-tag";

export type ArtifactSnapshotBinding = {
  schemaVersion: 1;
  identity: ArtifactIdentity;
  kind: ArtifactSnapshotKind;
  entityId: number;
  cacheKey: string;
  snapshotId: string;
  seedDigest: string;
};

const kinds = new Set<string>([
  "product",
  "product-category",
  "product-tag",
  "product-brand",
  "post-category",
  "post-tag",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validBinding(value: unknown): value is ArtifactSnapshotBinding {
  if (!isRecord(value) || value.schemaVersion !== 1 || !validateArtifactIdentity(value.identity).ok) return false;
  if (typeof value.kind !== "string" || !kinds.has(value.kind)) return false;
  if (!Number.isSafeInteger(value.entityId) || Number(value.entityId) <= 0) return false;
  if (typeof value.cacheKey !== "string" || value.cacheKey.length > 256) return false;
  if (typeof value.snapshotId !== "string" || !/^[a-f0-9]{32,128}$/.test(value.snapshotId)) return false;
  if (typeof value.seedDigest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value.seedDigest)) return false;
  const prefix = value.kind === "product"
    ? "product:"
    : value.kind.startsWith("product-")
      ? `${value.kind}:v3:`
      : `${value.kind}-archive:`;
  return value.cacheKey.startsWith(prefix) && value.cacheKey.length > prefix.length;
}

function sameIdentity(left: ArtifactIdentity, right: ArtifactIdentity): boolean {
  return left.siteKey === right.siteKey
    && left.locale === right.locale
    && left.route === right.route
    && left.shellVersion === right.shellVersion
    && left.variant === right.variant;
}

function sameBinding(left: ArtifactSnapshotBinding, right: ArtifactSnapshotBinding): boolean {
  return sameIdentity(left.identity, right.identity)
    && left.kind === right.kind
    && left.entityId === right.entityId
    && left.cacheKey === right.cacheKey
    && left.snapshotId === right.snapshotId
    && left.seedDigest === right.seedDigest;
}

/**
 * Check binding consistency, not snapshot provenance. Callers must supply a full
 * model validator and verify that a trusted producer captured both documents
 * under a race-free snapshot.
 */
export async function matchArtifactSnapshotEnvelope(
  artifactBinding: unknown,
  assetBinding: unknown,
  expectedIdentity: unknown,
  expectedKind: ArtifactSnapshotKind,
  expectedEntityId: number,
  expectedCacheKey: string,
  serializedSeed: string,
  validateModel: (value: unknown, kind: ArtifactSnapshotKind) => boolean,
): Promise<StorefrontHydrationPayloadV1 | null> {
  const identity = validateArtifactIdentity(expectedIdentity);
  if (
    typeof validateModel !== "function"
    || typeof serializedSeed !== "string"
    || !validBinding(artifactBinding)
    || !validBinding(assetBinding)
    || !identity.ok
    || !sameBinding(artifactBinding, assetBinding)
    || !sameIdentity(artifactBinding.identity, identity.value)
    || artifactBinding.kind !== expectedKind
    || artifactBinding.entityId !== expectedEntityId
    || artifactBinding.cacheKey !== expectedCacheKey
  ) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(serializedSeed);
  } catch {
    return null;
  }
  const payload = validateStorefrontHydrationPayload(parsed);
  if (
    !payload.ok
    || payload.value.shellVersion !== artifactBinding.identity.shellVersion
    || Date.parse(payload.value.expiresAt) <= Date.now()
  ) return null;
  const entry = payload.value.entries.find(({ cacheKey }) => cacheKey === artifactBinding.cacheKey);
  if (!entry || !isRecord(entry.value) || entry.value.databaseId !== artifactBinding.entityId) return null;
  if (artifactBinding.kind === "product") {
    if (!isRecord(entry.value.card) || !Array.isArray(entry.value.gallery)) return null;
  } else {
    const taxonomy = artifactBinding.kind.split("-")[1];
    if (entry.value.taxonomy !== taxonomy) return null;
    if (!Array.isArray(entry.value[artifactBinding.kind.startsWith("product-") ? "products" : "posts"])) return null;
    if (entry.value.enrichmentIncomplete === true) return null;
  }
  if (validateModel(entry.value, artifactBinding.kind) !== true) return null;

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serializedSeed));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return artifactBinding.seedDigest === `sha256:${hex}`
    ? { ...payload.value, entries: [entry] }
    : null;
}
