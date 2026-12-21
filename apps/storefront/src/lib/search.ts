import type { SearchResultItem } from "@funky/ui";
import { normalizeDisplayLabel } from "@funky/ui/src/seo/htmlEntities.ts";
import {
  graphqlRequest,
  STOREFRONT_BACKEND_PROFILE,
  STOREFRONT_EXPECTED_LOCALES,
} from "@funky/sdk";
import {
  mapStorefrontSearchResults,
  type StorefrontSearchQueryResult,
} from "./searchMapping.ts";
import {
  COMPATIBLE_SEARCH_QUERY,
  compatibleSearchQuery,
  isLegacyCommunityMemberSearchSchema,
  isSearchCompatibilitySchemaError,
  LEGACY_SEARCH_QUERY,
  SEARCH_QUERY,
  SINGLE_LANGUAGE_SEARCH_QUERY,
} from "./searchQuery.ts";
import { searchWordPressRest } from "./searchRest.ts";
import { createAsyncSearchCache } from "./asyncSearchCache.ts";
import { removeGraphqlFieldSelections } from "./graphqlFieldFallback.ts";
import { searchTitleEndpoint } from "./titleSearch.ts";

export { mapStorefrontSearchResults, SEARCH_QUERY };
export type { StorefrontSearchQueryResult };

const cachedSearch = createAsyncSearchCache<SearchResultItem[]>({
  ttlMs: 15_000,
  maxEntries: 48,
});
const searchLocales = STOREFRONT_EXPECTED_LOCALES.filter((locale): locale is string => typeof locale === "string");

class SearchSourcesError extends Error {
  constructor(message: string, readonly errors: unknown[]) {
    super(message);
    this.name = "SearchSourcesError";
  }
}

export function searchStorefront(
  query: string,
  backendLanguageCode: string,
  routeLanguageCode: string,
  t: (key: string) => string = (key) => key,
): Promise<SearchResultItem[]> {
  const normalizedQuery = query.trim();
  if (normalizedQuery.length < 2) return Promise.resolve([]);
  const cacheKey = JSON.stringify([
    STOREFRONT_BACKEND_PROFILE,
    backendLanguageCode,
    routeLanguageCode,
    normalizedQuery.toLocaleLowerCase(),
  ]);
  return cachedSearch(cacheKey, () => fetchStorefrontSearch(
    normalizedQuery,
    backendLanguageCode,
    routeLanguageCode,
    t,
  ));
}

async function fetchStorefrontSearch(
  query: string,
  backendLanguageCode: string,
  routeLanguageCode: string,
  t: (key: string) => string,
): Promise<SearchResultItem[]> {
  if (STOREFRONT_BACKEND_PROFILE === "blog") {
    const [titleResult, termResult] = await Promise.allSettled([
      searchTitleEndpoint(query, backendLanguageCode, "blog"),
      searchWordPressRest(query, routeLanguageCode, t, { normalizeLabel: normalizeDisplayLabel, termsOnly: true }),
    ]);
    if (titleResult.status === "fulfilled" && titleResult.value) {
      if (termResult.status === "rejected") console.warn("[search] Taxonomy search failed; showing content results.", termResult.reason);
      const content = mapStorefrontSearchResults(
        titleResult.value, query, routeLanguageCode, t, normalizeDisplayLabel, searchLocales,
      );
      return [...content, ...(termResult.status === "fulfilled" ? termResult.value : [])];
    }
    if (titleResult.status === "rejected") {
      if (termResult.status === "rejected") throw new SearchSourcesError("Content and taxonomy search failed", [titleResult.reason, termResult.reason]);
      console.warn("[search] Title search failed; showing taxonomy results.", titleResult.reason);
      return termResult.value;
    }
    console.warn("[search] Title search is unavailable on this theme; using the legacy search.");
    try {
      return await searchWordPressRest(query, routeLanguageCode, t, {
        normalizeLabel: normalizeDisplayLabel,
      });
    } catch (error) {
      if (termResult.status === "rejected") throw new SearchSourcesError("Legacy and taxonomy search failed", [error, termResult.reason]);
      console.warn("[search] Legacy search failed; showing taxonomy results.", error);
      return termResult.value;
    }
  }
  const [titleResult, supplementResult] = await Promise.allSettled([
    searchTitleEndpoint(query, backendLanguageCode, "all"),
    fetchGraphqlSearch(query, backendLanguageCode, true),
  ]);
  if (titleResult.status === "fulfilled" && titleResult.value) {
    if (supplementResult.status === "rejected") console.warn("[search] Supplemental search failed; showing content results.", supplementResult.reason);
    return mapStorefrontSearchResults(
      { ...(supplementResult.status === "fulfilled" ? supplementResult.value : {}), ...titleResult.value },
      query, routeLanguageCode, t, normalizeDisplayLabel, searchLocales,
    );
  }
  if (titleResult.status === "rejected") {
    if (supplementResult.status === "rejected") throw new SearchSourcesError("Content and supplemental search failed", [titleResult.reason, supplementResult.reason]);
    console.warn("[search] Title search failed; showing supplemental results.", titleResult.reason);
    return mapStorefrontSearchResults(supplementResult.value, query, routeLanguageCode, t, normalizeDisplayLabel, searchLocales);
  }
  console.warn("[search] Title search is unavailable on this theme; using the legacy search.");
  try {
    const data = await fetchGraphqlSearch(query, backendLanguageCode, false);
    return mapStorefrontSearchResults(data, query, routeLanguageCode, t, normalizeDisplayLabel, searchLocales);
  } catch (error) {
    if (supplementResult.status === "rejected") throw new SearchSourcesError("Legacy and supplemental search failed", [error, supplementResult.reason]);
    console.warn("[search] Legacy search failed; showing supplemental results.", error);
    return mapStorefrontSearchResults(supplementResult.value, query, routeLanguageCode, t, normalizeDisplayLabel, searchLocales);
  }
}

async function fetchGraphqlSearch(
  query: string,
  backendLanguageCode: string,
  supplementalOnly: boolean,
): Promise<StorefrontSearchQueryResult> {
  const selectFields = (source: string) => supplementalOnly
    ? ["products", "posts", "pages", "communityPosts"].reduce(removeGraphqlFieldSelections, source)
    : source;
  const variables = {
    search: query,
    language: backendLanguageCode,
  };
  const primaryQuery = STOREFRONT_EXPECTED_LOCALES.length > 1
    ? selectFields(SEARCH_QUERY)
    : selectFields(SINGLE_LANGUAGE_SEARCH_QUERY);
  let response = await graphqlRequest<StorefrontSearchQueryResult>(primaryQuery, variables);
  let currentQuery = primaryQuery;
  if (isLegacyCommunityMemberSearchSchema(response.errors)) {
    const legacyQuery = STOREFRONT_EXPECTED_LOCALES.length > 1
      ? selectFields(LEGACY_SEARCH_QUERY)
      : primaryQuery.replace("communityMembers(search: $search, first: 6)", "communityMembers");
    currentQuery = legacyQuery;
    response = await graphqlRequest<StorefrontSearchQueryResult>(legacyQuery, variables);
  }
  if (isSearchCompatibilitySchemaError(response.errors)) {
    const fallbackQuery = selectFields(COMPATIBLE_SEARCH_QUERY);
    const compatibleQuery = compatibleSearchQuery(currentQuery, response.errors) || fallbackQuery;
    response = await graphqlRequest<StorefrontSearchQueryResult>(compatibleQuery, variables);
    if (compatibleQuery !== fallbackQuery && isSearchCompatibilitySchemaError(response.errors)) {
      response = await graphqlRequest<StorefrontSearchQueryResult>(fallbackQuery, variables);
    }
  }
  const { data, errors } = response;
  if (errors?.length) throw new Error(errors.map(({ message }) => message).join("; "));
  if (!data) throw new Error("The storefront search returned no data");

  return data;
}
