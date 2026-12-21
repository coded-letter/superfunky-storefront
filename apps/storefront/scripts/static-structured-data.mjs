import { buildProductStructuredData } from "../src/lib/productJsonLd.mjs";
import { buildAuthorStructuredData, buildPostStructuredData } from "../src/lib/contentJsonLd.mjs";

export function buildStaticStructuredData({ route, base, value, currency, siteName, absoluteUrl, merchantPolicy }) {
  if (route.type === "User") {
    return buildAuthorStructuredData({ base, author: value });
  }
  if (route.type === "Post" && route.contentTitle) {
    base = { ...base, headline: route.contentTitle };
  }
  if (!value || typeof value !== "object") return base;
  if (route.type === "Post" && value.title) {
    return buildPostStructuredData({ base, post: value, siteName, absoluteUrl });
  }
  if (value.card && value.gallery) {
    return buildProductStructuredData({ base, product: value, currency, merchantPolicy });
  }
  return base;
}

export function staticBreadcrumbs(route, configuredLanguageCodes) {
  if (route.breadcrumbs?.length > 1) return route.breadcrumbs;
  const path = route.path?.replace(/^\/|\/$/g, "").toLowerCase();
  const isHome = !path || (configuredLanguageCodes.length >= 2 && configuredLanguageCodes.includes(path));
  if (route.type !== "Page" || isHome || !route.cmsPage?.title) return [];
  return [{ name: "Home", url: "/" }, { name: route.cmsPage.title }];
}
