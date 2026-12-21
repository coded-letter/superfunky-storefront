import type { CommerceTaxonomy, CommerceTaxonomyIdentifierType } from "./commerce";
import type { PostTaxonomy, TaxonomyIdentifierType } from "./postArchives";

export type TaxonomyArchiveIdentifier = {
  identifier: string;
  idType: CommerceTaxonomyIdentifierType;
};

export function commerceTaxonomyForPath(pathname: string, languageCodes: readonly string[]): CommerceTaxonomy | null {
  const segments = pathname.split("/").filter(Boolean);
  const firstSegment = segments[0]?.toLowerCase();
  const routeSegments = languageCodes.some((code) => code.toLowerCase() === firstSegment)
    ? segments.slice(1)
    : segments;
  const [prefix, child] = routeSegments;
  if (["product-category", "kategoria-produktu", "pro-cat", "pro-category"].includes(prefix)) return "category";
  if (["product-tag", "pro-tag"].includes(prefix)) return "tag";
  if (prefix === "brand" || (prefix === "product-brand" && child)) return "brand";
  if (prefix === "shop" && child === "category") return "category";
  if (prefix === "shop" && child === "tag") return "tag";
  if (prefix === "shop" && child === "brand") return "brand";
  return null;
}

export function resolvePostTaxonomyArchiveIdentifier(
  pathname: string,
  taxonomy: PostTaxonomy,
): { identifier: string; idType: TaxonomyIdentifierType } {
  const legacy = pathname.match(taxonomy === "category"
    ? /^\/blog\/category\/([^/]+)\/?$/
    : /^\/blog\/tag\/([^/]+)\/?$/);
  if (legacy) return { identifier: decodePathSegment(legacy[1]), idType: "SLUG" };
  const withLeadingSlash = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return {
    identifier: withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`,
    idType: "URI",
  };
}

export function postTaxonomyArchiveCacheKey(
  taxonomy: PostTaxonomy,
  identity: { identifier: string; idType: TaxonomyIdentifierType },
  languageCode: string,
): string {
  return `post-${taxonomy}-archive:${identity.idType}:${identity.identifier}:${languageCode}`;
}

export function resolveTaxonomyArchiveIdentifier(
  pathname: string,
  routeSlug?: string,
): TaxonomyArchiveIdentifier {
  const route = pathname.match(/^\/shop\/(?:category|tag|brand)\/([^/]+)\/?$/)
    || pathname.match(/^\/[^/]+\/brand\/([^/]+)\/?$/);
  const slug = routeSlug || route?.[1];
  if (slug) {
    return { identifier: decodePathSegment(slug), idType: "SLUG" };
  }

  return { identifier: normalizeTaxonomyUri(pathname), idType: "URI" };
}

export function normalizeTaxonomyUri(pathname: string): string {
  const path = pathname.split(/[?#]/, 1)[0] || "/";
  const withLeadingSlash = path.startsWith("/") ? path : `/${path}`;
  const normalizedSegments = withLeadingSlash
    .split("/")
    .map((segment) => encodePathSegment(segment))
    .join("/")
    .replace(/\/+/g, "/");
  return normalizedSegments.endsWith("/") ? normalizedSegments : `${normalizedSegments}/`;
}

export function taxonomyNotFoundMessage(taxonomy: CommerceTaxonomy): string {
  if (taxonomy === "category") return "No products found in this category.";
  if (taxonomy === "tag") return "No products found with this tag.";
  return "No products found for this brand.";
}

export function taxonomyEmptyMessage(taxonomy: CommerceTaxonomy): string {
  if (taxonomy === "category") return "No products found in this category.";
  if (taxonomy === "tag") return "No products found with this tag.";
  return "No products found for this brand.";
}

function encodePathSegment(segment: string): string {
  try {
    return encodeURIComponent(decodeURIComponent(segment));
  } catch {
    return encodeURIComponent(segment);
  }
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
