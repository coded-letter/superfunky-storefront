import { resolveLocalizedPageUri, resolvePathLanguageCode } from "@funky/ui/src/locale/urlPaths.ts";
import {
  classifyPageRouteKeys,
  resolveRoutePageUri,
  type RoutePageNode,
  type StorefrontRouteKey,
} from "./storefrontRouteClassification.ts";

export type RouteRegistryEntry = {
  key: StorefrontRouteKey;
  uri: string;
  languageCode: string;
};

export const ROUTE_REGISTRY_CACHE_KEY = "storefront-route-registry:v11";

export function routeRegistryCacheKey(defaultLanguage: string, languageCodes: readonly string[]): string {
  return `${ROUTE_REGISTRY_CACHE_KEY}:${defaultLanguage}:${languageCodes.join(",")}`;
}

export function routeRegistryEntriesForPage(
  page: RoutePageNode,
  defaultLanguage: string,
  languageCodes: readonly string[],
  allowUnconfiguredPrefix: boolean,
): RouteRegistryEntry[] {
  const fallbackUri = resolveRoutePageUri(page);
  if (!fallbackUri) return [];
  const languageCode = page.language?.code?.toLowerCase()
    || resolvePathLanguageCode(fallbackUri, languageCodes, defaultLanguage, allowUnconfiguredPrefix);
  const pageUri = resolveLocalizedPageUri(page.uri, page.slug, languageCode, languageCodes);
  if (!pageUri) return [];
  const uri = pageUri.endsWith("/") ? pageUri : `${pageUri}/`;
  return classifyPageRouteKeys(page).map((key) => ({ key, uri, languageCode }));
}
