import assert from "node:assert/strict";
import test from "node:test";
import type { CmsPage } from "./pages";
import { resolveLocalizedSpecialPage } from "./specialPages.ts";

function page(languageCode: string, translations: CmsPage["translations"] = [], uri = ""): CmsPage {
  return { languageCode, translations, uri } as CmsPage;
}

test("uses the language-prefixed special page when it matches", async () => {
  const calls: string[] = [];
  const expected = page("el", [], "/el/404/");
  const result = await resolveLocalizedSpecialPage("404", "EL", async (uri) => {
    calls.push(uri);
    return expected;
  });

  assert.equal(result, expected);
  assert.deepEqual(calls, ["/el/404/"]);
});

test("resolves the requested translation from the default special page", async () => {
  const translated = page("el", [], "/el/not-found/");
  const result = await resolveLocalizedSpecialPage("404", "el", async (uri) => {
    if (uri === "/el/404/") return null;
    if (uri === "/404/") return page("en", [{ databaseId: 2, languageCode: "el", uri: "/el/not-found/" }], "/404/");
    return translated;
  });

  assert.equal(result, translated);
});

test("returns null when no matching special page translation exists", async () => {
  const result = await resolveLocalizedSpecialPage("404", "el", async (uri) =>
    uri === "/404/" ? page("en", [], "/404/") : null,
  );

  assert.equal(result, null);
});

test("falls back to the WordPress-safe 4o4 page slug", async () => {
  const calls: string[] = [];
  const expected = page("en", [], "/en/4o4/");
  const result = await resolveLocalizedSpecialPage("404", "en", async (uri) => {
    calls.push(uri);
    return uri === "/en/4o4/" ? expected : null;
  });

  assert.equal(result, expected);
  assert.deepEqual(calls, ["/en/404/", "/404/", "/en/4o4/"]);
});

test("ignores unrelated pages the backend returns for an unknown 404 URI", async () => {
  const home = page("en", [], "/en/");
  const result = await resolveLocalizedSpecialPage("404", "en", async () => home);
  assert.equal(result, null);
});

test("rejects unrelated or wrong-language pages returned for a translated 404 URI", async () => {
  for (const falseMatch of [page("en", [], "/en/"), page("pl", [], "/en/not-found/")]) {
    const result = await resolveLocalizedSpecialPage("404", "en", async (uri) => {
      if (uri === "/4o4/") return page("pl", [{ databaseId: 9, languageCode: "en", uri: "/en/not-found/" }], "/4o4/");
      return uri === "/en/not-found/" ? falseMatch : null;
    });
    assert.equal(result, null);
  }
});

test("resolves a numbered translation (4o4 -> 404-2) through the default page", async () => {
  const english = page("en", [], "/en/404-2/");
  const result = await resolveLocalizedSpecialPage("404", "en", async (uri) => {
    if (uri === "/4o4/") return page("pl", [{ databaseId: 9, languageCode: "en", uri: "/en/404-2/" }], "/4o4/");
    if (uri === "/en/404-2/") return english;
    return null;
  });
  assert.equal(result, english);
});
