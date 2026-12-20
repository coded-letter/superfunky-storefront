import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("missing public content uses the shared CMS 404 with an immediate noindex fallback", () => {
  for (const path of [
    "../pages/ContentNodeRoute.tsx",
    "../pages/NotFoundMockupPage.tsx",
    "../pages/PageMockupPage.tsx",
    "../pages/PostMockupPage.tsx",
    "../pages/ProductMockupPage.tsx",
    "../pages/PostTaxonomyArchivePage.tsx",
    "../pages/ProductTaxonomyArchivePage.tsx",
  ]) {
    assert.match(source(path), /<NotFoundContent\s*\/>/, path);
  }
  assert.match(source("../components/NotFoundContent.tsx"), /robots="noindex, follow"/);
  assert.match(source("../components/NotFoundContent.tsx"), /<WordPressSpecialPageContent pageSlug="404"/);
  assert.match(source("../components/WordPressSpecialPageContent.tsx"), /showFallbackWhileLoading/);
  assert.match(source("../components/CmsPageContent.tsx"), /showFallbackWhileLoading && fallback !== undefined/);
});

test("unavailable routes are not silently converted into missing pages", () => {
  const route = source("../pages/ContentNodeRoute.tsx");
  assert.match(route, /if \(error \|\| fatalPageError \|\| languageFallbackError\)[\s\S]*?role="alert"/);
  const page = source("../components/CmsPageContent.tsx");
  assert.match(page, /error instanceof ProtectedPageError/);
  assert.match(page, /if \(!page\)[\s\S]*?notFoundFallback/);
});
