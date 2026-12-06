import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStaticRouteRegistryEntries,
  resolveStaticRouteRegistryPath,
} from "./static-route-registry.mjs";
import { readFileSync } from "node:fs";

const prerenderSource = readFileSync(new URL("./prerender.mjs", import.meta.url), "utf8");
const storefrontPathsSource = readFileSync(
  new URL("../src/lib/storefrontRouteRegistry.ts", import.meta.url),
  "utf8",
);

function cmsRoute(path, lang, overrides = {}) {
  return {
    path,
    lang,
    cmsPage: {
      uri: overrides.uri ?? `${path === "/" ? "/" : `${path.replace(/\/+$/, "")}/`}`,
      slug: overrides.slug ?? (path.replace(/^\/+/, "").replace(/\/+$/, "") || "home"),
      languageCode: lang,
      headlessShortcodes: overrides.headlessShortcodes ?? [],
      ...overrides,
    },
  };
}

test("buildStaticRouteRegistryEntries classifies configured special pages from build-time routes", () => {
  const routes = [
    cmsRoute("/en/moje-konto", "en", { headlessShortcodes: ["[account]"] }),
    cmsRoute("/pl/moje-konto", "pl", { headlessShortcodes: ["[account]"] }),
    cmsRoute("/en/wishlist", "en", { headlessShortcodes: ["[wishlist]"] }),
    cmsRoute("/pl/polityka-prywatnosci", "pl", { isPrivacyPolicyPage: true }),
    cmsRoute("/pl/regulamin", "pl", { isTermsPage: true }),
    cmsRoute("/pl/produkty", "pl", { isShopPage: true }),
    // Non-page routes (no cmsPage, e.g. product/community routes) are ignored.
    { path: "/en/product/widget", lang: "en" },
  ];

  const entries = buildStaticRouteRegistryEntries(routes);

  assert.deepEqual(
    entries.filter((entry) => entry.key === "account").map((entry) => [entry.languageCode, entry.uri]),
    [["en", "/en/moje-konto/"], ["pl", "/pl/moje-konto/"]],
  );
  assert.deepEqual(
    entries.filter((entry) => entry.key === "wishlist").map((entry) => [entry.languageCode, entry.uri]),
    [["en", "/en/wishlist/"]],
  );
  assert.deepEqual(
    entries.filter((entry) => entry.key === "privacy-policy").map((entry) => [entry.languageCode, entry.uri]),
    [["pl", "/pl/polityka-prywatnosci/"]],
  );
  assert.deepEqual(
    entries.filter((entry) => entry.key === "terms").map((entry) => [entry.languageCode, entry.uri]),
    [["pl", "/pl/regulamin/"]],
  );
  assert.deepEqual(
    entries.filter((entry) => entry.key === "shop").map((entry) => [entry.languageCode, entry.uri]),
    [["pl", "/pl/produkty/"]],
  );
});

test("resolveStaticRouteRegistryPath prefers the exact language match", () => {
  const entries = [
    { key: "account", uri: "/en/moje-konto/", languageCode: "en" },
    { key: "account", uri: "/pl/moje-konto/", languageCode: "pl" },
  ];

  assert.equal(
    resolveStaticRouteRegistryPath(entries, "account", "pl", "/pl/account/"),
    "/pl/moje-konto/",
  );
});

test("resolveStaticRouteRegistryPath falls back to English, then any match, then the fallback", () => {
  const englishOnly = [{ key: "wishlist", uri: "/en/wishlist/", languageCode: "en" }];
  assert.equal(
    resolveStaticRouteRegistryPath(englishOnly, "wishlist", "ja", "/ja/wishlist/"),
    "/en/wishlist/",
  );

  const otherLanguageOnly = [{ key: "wishlist", uri: "/de/wunschliste/", languageCode: "de" }];
  assert.equal(
    resolveStaticRouteRegistryPath(otherLanguageOnly, "wishlist", "ja", "/ja/wishlist/"),
    "/de/wunschliste/",
  );

  assert.equal(
    resolveStaticRouteRegistryPath([], "wishlist", "ja", "/ja/wishlist/"),
    "/ja/wishlist/",
  );
});

test("prerender and runtime share the legal-page route registry cache key", () => {
  const runtimeKey = storefrontPathsSource.match(/ROUTE_REGISTRY_CACHE_KEY = "([^"]+)"/)?.[1];
  assert.ok(runtimeKey);
  assert.match(prerenderSource, /cacheKey: routeRegistryCacheKey\(/);
  assert.match(runtimeKey, /^storefront-route-registry:v\d+$/);
});
