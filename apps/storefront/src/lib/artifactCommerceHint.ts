import { normalizePublicRoutePath, validateStorefrontHydrationPayload } from "@funky/shared";

export type ArtifactCommerceHint =
  | { kind: "product" }
  | { kind: "taxonomy"; taxonomy: "category" | "tag" | "brand" };

export function artifactCommerceHint(
  payload: unknown,
  pathname: string,
  shellVersion: string,
  languageCode: string,
  visibleKind: "product" | "archive" | null,
): ArtifactCommerceHint | null {
  const parsed = validateStorefrontHydrationPayload(payload);
  const route = normalizePublicRoutePath(pathname);
  if (!parsed.ok || !route || !shellVersion || parsed.value.shellVersion !== shellVersion) return null;
  const language = languageCode.toLowerCase();
  if (!parsed.value.entries.some(({ cacheKey }) => cacheKey === `artifact-navigation:v1:${language}`)) return null;
  const entry = parsed.value.entries.find(({ cacheKey }) => cacheKey === `artifact-route:v1:${route}`);
  const value = entry?.value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (
    visibleKind === "product"
    && value.type === "product"
    && value.postType === "product"
    && Number.isSafeInteger(value.databaseId)
    && Number(value.databaseId) > 0
    && typeof value.uri === "string"
    && normalizePublicRoutePath(value.uri) === route
  ) return { kind: "product" };
  if (
    visibleKind !== "archive"
    || value.type !== "taxonomy"
    || value.route !== route
    || !Number.isSafeInteger(value.termId)
    || Number(value.termId) <= 0
  ) return null;
  if (value.taxonomy === "product_cat") return { kind: "taxonomy", taxonomy: "category" };
  if (value.taxonomy === "product_tag") return { kind: "taxonomy", taxonomy: "tag" };
  if (value.taxonomy === "product_brand") return { kind: "taxonomy", taxonomy: "brand" };
  return null;
}
