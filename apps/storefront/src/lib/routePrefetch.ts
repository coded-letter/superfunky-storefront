import { getContentNodeInfo } from "./contentNodes";
import { getProductArchive, getProductByUriOrSlug, refreshSimpleArchiveSnapshot, refreshSimpleProductSnapshot, type CommerceTaxonomy } from "./commerce";
import { prefetchIncrementalData, refreshIncrementalData } from "@funky/sdk/react";
import { getAuthorArchive } from "./authors";
import { getPageByUri } from "./pages";
import { getPostTaxonomyArchive, type PostTaxonomy, type TaxonomyIdentifierType } from "./postArchives";
import { getPostByUri } from "./posts";
import { backendPostUriFromStorefrontPath } from "./postRoutePaths.mjs";
import { productRouteIdentifier } from "./productRoutes";
import { artifactRouteHydrationEnabled, warmStorefrontDocument } from "./storefrontDocumentWarmup";
import { postTaxonomyArchiveCacheKey, resolvePostTaxonomyArchiveIdentifier, resolveTaxonomyArchiveIdentifier } from "./taxonomyRoutes";
import { COMMERCE_REFRESH_INTERVAL_MS } from "./commerceRefreshPolicy";

function commerceTaxonomyForPath(pathname: string, languageCodes: readonly string[]): CommerceTaxonomy | null {
  const segments = pathname.split("/").filter(Boolean);
  const firstSegment = segments[0]?.toLowerCase();
  const routeSegments = languageCodes.some((code) => code.toLowerCase() === firstSegment)
    ? segments.slice(1)
    : segments;
  if (["product-category", "kategoria-produktu", "pro-cat", "pro-category"].includes(routeSegments[0])) return "category";
  if (["product-tag", "pro-tag"].includes(routeSegments[0])) return "tag";
  if (["brand", "product-brand"].includes(routeSegments[0])) return "brand";
  if (routeSegments[0] === "shop" && routeSegments[1] === "category") return "category";
  if (routeSegments[0] === "shop" && routeSegments[1] === "tag") return "tag";
  if (routeSegments[0] === "shop" && routeSegments[1] === "brand") return "brand";
  return null;
}

function publicArchiveForPath(
  pathname: string,
  languageCodes: readonly string[],
): { type: "author"; slug: string } | {
  type: "taxonomy";
  taxonomy: PostTaxonomy;
  identifier: string;
  idType: TaxonomyIdentifierType;
} | null {
  const segments = pathname.split("/").filter(Boolean);
  const firstSegment = segments[0]?.toLowerCase();
  const routeSegments = languageCodes.some((code) => code.toLowerCase() === firstSegment)
    ? segments.slice(1)
    : segments;
  const [prefix, slug] = routeSegments;
  if (prefix === "author" && slug) return { type: "author", slug };
  if (prefix === "blog" && ["category", "tag"].includes(routeSegments[1]) && routeSegments[2]) {
    const taxonomy = routeSegments[1] as PostTaxonomy;
    return {
      type: "taxonomy",
      taxonomy,
      ...resolvePostTaxonomyArchiveIdentifier(pathname, taxonomy),
    };
  }
  if (["category", "tag"].includes(prefix) && slug) {
    return {
      type: "taxonomy",
      taxonomy: prefix as PostTaxonomy,
      ...resolvePostTaxonomyArchiveIdentifier(pathname, prefix as PostTaxonomy),
    };
  }
  if (["c", "t"].includes(prefix) && slug) {
    const taxonomy = prefix === "c" ? "category" : "tag";
    return {
      type: "taxonomy",
      taxonomy,
      ...resolvePostTaxonomyArchiveIdentifier(pathname, taxonomy),
    };
  }
  return null;
}

export async function prefetchStorefrontRoute(
  to: string,
  languageCode: string,
  languageBackendCode: string,
  languageCodes: string[],
): Promise<void> {
  const url = new URL(to, window.location.origin);
  const documentWarmup = warmStorefrontDocument(`${url.pathname}${url.search}`);
  await documentWarmup;
  if (artifactRouteHydrationEnabled) return;
  const pathname = url.pathname;
  const uri = pathname === "/" ? "/" : `${pathname.replace(/\/+$/, "")}/`;
  const taxonomy = commerceTaxonomyForPath(pathname, languageCodes);
  if (taxonomy) {
    const identifier = resolveTaxonomyArchiveIdentifier(pathname);
    await refreshIncrementalData(
      `product-${taxonomy}:v3:${identifier.idType}:${identifier.identifier}:${languageCode}`,
      () => getProductArchive(
        taxonomy,
        identifier.identifier,
        identifier.idType,
        languageCode,
        languageBackendCode,
        languageCodes,
      ),
      (cached) => cached ? refreshSimpleArchiveSnapshot(cached, undefined, {
        taxonomy, ...identifier, languageCode,
      }) : Promise.resolve(null),
      undefined,
      COMMERCE_REFRESH_INTERVAL_MS,
    );
    return;
  }
  const publicArchive = publicArchiveForPath(pathname, languageCodes);
  if (publicArchive?.type === "author") {
    await prefetchIncrementalData(
      `author:v3:${publicArchive.slug}:${languageCode}:${languageBackendCode}:${languageCodes.join(",")}`,
      () => getAuthorArchive(
        publicArchive.slug,
        languageBackendCode,
        languageCode,
        languageCodes,
      ),
    );
    return;
  }
  if (publicArchive?.type === "taxonomy") {
    await prefetchIncrementalData(
      postTaxonomyArchiveCacheKey(publicArchive.taxonomy, publicArchive, languageCode),
      () => getPostTaxonomyArchive(
        publicArchive.taxonomy,
        publicArchive.identifier,
        publicArchive.idType,
        languageCode,
      ),
    );
    return;
  }
  const shopProduct = pathname.match(/^\/(?:shop|sklep|produkt)\/(?!category\/|tag\/|brand\/)([^/]+)\/?$/);
  const localizedProduct = languageCodes.some((code) =>
    pathname.toLowerCase().startsWith(`/${code.toLowerCase()}/produkt/`));
  if (shopProduct || localizedProduct || /^\/product\//.test(pathname)) {
    const identifier = productRouteIdentifier(pathname);
    await refreshIncrementalData(
      `product:${identifier}`,
      () => getProductByUriOrSlug(identifier, languageCode),
      (cached) => cached ? refreshSimpleProductSnapshot(cached, identifier, languageCode) : Promise.resolve(null),
      undefined,
      COMMERCE_REFRESH_INTERVAL_MS,
    );
    return;
  }

  const routeSegments = pathname.split("/").filter(Boolean);
  const firstSegment = routeSegments[0]?.toLowerCase();
  const unprefixedSegments = languageCodes.some((code) => code.toLowerCase() === firstSegment)
    ? routeSegments.slice(1)
    : routeSegments;
  if (unprefixedSegments.length === 2
    && unprefixedSegments[0] === "blog"
    && !["category", "tag", "author"].includes(unprefixedSegments[1])) {
    const postUri = backendPostUriFromStorefrontPath(pathname);
    await prefetchIncrementalData(`post:${postUri}`, () => getPostByUri(postUri));
    return;
  }

  const page = await prefetchIncrementalData(`content-page-by-uri:v1:${uri}`, () => getPageByUri(uri));
  if (page) {
    await prefetchIncrementalData(`page:${uri}`, () => getPageByUri(uri));
    return;
  }
  const node = await prefetchIncrementalData(
    `content-node:v3:${uri}`,
    () => getContentNodeInfo(uri, undefined, undefined, { probePage: false }),
  );
  if (node?.type === "Page") {
    await prefetchIncrementalData(`page:${uri}`, () => getPageByUri(uri));
  } else if (node?.type === "Post") {
    await prefetchIncrementalData(`post:${uri}`, () => getPostByUri(uri));
  } else if (node?.type === "Product") {
    const identifier = productRouteIdentifier(pathname);
    await refreshIncrementalData(
      `product:${identifier}`,
      () => getProductByUriOrSlug(identifier, languageCode),
      (cached) => cached ? refreshSimpleProductSnapshot(cached, identifier, languageCode) : Promise.resolve(null),
      undefined,
      COMMERCE_REFRESH_INTERVAL_MS,
    );
  }
}
