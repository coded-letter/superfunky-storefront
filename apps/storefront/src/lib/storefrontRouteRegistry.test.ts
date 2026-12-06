import assert from "node:assert/strict";
import test from "node:test";
import { resolveCanonicalLanguageRoute } from "../../../../packages/ui/src/locale/urlPaths.ts";
import { routeRegistryCacheKey, routeRegistryEntriesForPage } from "./storefrontRouteRegistry.ts";

test("route registry uses discovered languages to preserve translated blog paths", () => {
  const languages = ["pl", "en"];
  const entries = [
    ...routeRegistryEntriesForPage({
      uri: "/blog/", slug: "blog", language: { code: "PL" }, headlessShortcodes: [],
    }, "pl", languages, false),
    ...routeRegistryEntriesForPage({
      uri: "/en/journal/", slug: "journal", language: { code: "EN" }, headlessShortcodes: ["[funkycommerce_blog]"],
    }, "pl", languages, false),
  ];
  assert.deepEqual(entries.map(({ uri }) => uri), ["/blog/", "/en/journal/"]);
  assert.deepEqual(resolveCanonicalLanguageRoute(entries, "/en/journal/", "pl", languages), {
    key: "blog", targetPath: "/blog/",
  });
  assert.deepEqual(resolveCanonicalLanguageRoute(entries, "/blog/", "en", languages), {
    key: "blog", targetPath: "/en/journal/",
  });
  assert.notEqual(routeRegistryCacheKey("pl", ["pl"]), routeRegistryCacheKey("pl", languages));
});

test("route registry keeps single-language routes and supports URI-less translated pages", () => {
  assert.equal(routeRegistryEntriesForPage({
    uri: "/shop/", slug: "shop", language: null,
  }, "pl", ["pl"], false)[0]?.uri, "/shop/");
  assert.equal(routeRegistryEntriesForPage({
    uri: null, slug: "blog", language: { code: "EN" },
  }, "pl", ["pl", "en"], false)[0]?.uri, "/en/blog/");
  assert.equal(routeRegistryEntriesForPage({
    uri: "/en/journal/", slug: "journal", language: { code: "EN" }, headlessShortcodes: ["[funkycommerce_blog]"],
  }, "en", [], false)[0]?.uri, "/en/journal/");
  assert.equal(routeRegistryEntriesForPage({
    uri: "/en/journal/", slug: "journal", language: null, headlessShortcodes: ["[funkycommerce_blog]"],
  }, "pl", ["pl", "en"], true)[0]?.languageCode, "en");
});
