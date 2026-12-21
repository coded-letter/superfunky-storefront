import { backendPathFromUrl, restUrl } from "@funky/sdk";
import type { StorefrontSearchQueryResult } from "./searchMapping.ts";

type TitleSearchData = Pick<StorefrontSearchQueryResult, "posts" | "pages"> &
  Partial<Pick<StorefrontSearchQueryResult, "products" | "communityPosts">>;

export function createTitleSearchClient(endpoint: string | undefined, fetchImpl: typeof fetch = fetch) {
  let unavailable = false;
  return async (query: string, language: string, scope: "blog" | "all"): Promise<TitleSearchData | null> => {
    if (!endpoint || unavailable) return null;
    const url = new URL(endpoint);
    url.searchParams.set("search", query);
    url.searchParams.set("language", language.toLowerCase());
    url.searchParams.set("scope", scope);
    const response = await fetchImpl(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (response.status === 404) {
      const body: unknown = await response.clone().json().catch(() => null);
      if (body && typeof body === "object" && "code" in body && body.code === "rest_no_route") {
        unavailable = true;
        return null;
      }
    }
    if (!response.ok) throw new Error(`The storefront title search failed with status ${response.status}`);
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") throw new Error("The storefront title search returned invalid data");
    const object = data as Record<string, unknown>;
    const connectionFor = (key: string) => {
      const connection = object[key];
      if (!connection || typeof connection !== "object" || !("nodes" in connection) || !Array.isArray(connection.nodes)) {
        throw new Error(`The storefront title search returned invalid ${key} results`);
      }
      return { nodes: connection.nodes.map((node: unknown) => {
        if (!node || typeof node !== "object") throw new Error(`The storefront title search returned an invalid ${key} result`);
        const value = node as Record<string, unknown>;
        if (typeof value.id !== "string" || typeof value.title !== "string" || typeof value.slug !== "string"
          || typeof value.uri !== "string" || !value.uri.startsWith("/") || value.uri.startsWith("//")
          || /[\\\u0000-\u001f\u007f]/.test(value.uri)) {
          throw new Error(`The storefront title search returned an invalid ${key} result`);
        }
        return {
          id: value.id,
          title: value.title,
          name: value.title,
          slug: value.slug,
          uri: backendPathFromUrl(value.uri, ""),
        };
      }) };
    };
    const common = { posts: connectionFor("posts"), pages: connectionFor("pages") };
    return scope === "blog"
      ? common
      : { ...common, products: connectionFor("products"), communityPosts: connectionFor("communityPosts") };
  };
}

export const searchTitleEndpoint = createTitleSearchClient(restUrl("funkycommerce/v1/title-search"));
