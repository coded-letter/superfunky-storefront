import assert from "node:assert/strict";
import test from "node:test";
import { canonicalLanguageRootPath, languageHomePath, normalizeLanguagePath } from "./urlPaths.ts";

const codes = ["en", "pl"];

test("does not add a language prefix to static asset paths", () => {
  for (const path of [
    "/wp-content/uploads/2026/08/pricelist.pdf",
    "/files/menu.pdf?download=1",
    "/docs/guide.PDF#page=2",
    "/files/report.docx?download=1",
    "/wp-content/uploads/archive.custom",
    "/files/workbook.xlsx",
    "/files/presentation.pptx",
  ]) {
    assert.equal(normalizeLanguagePath(path, "pl", codes), path);
  }
});

test("still prefixes regular routes", () => {
  assert.equal(normalizeLanguagePath("/shop/", "pl", codes), "/pl/shop/");
});

test("language home links retain their trailing slash and URL suffix", () => {
  assert.equal(normalizeLanguagePath("/", "en", ["pl", "en"]), "/en/");
  assert.equal(normalizeLanguagePath("/en?source=menu#top", "en", ["pl", "en"]), "/en/?source=menu#top");
  assert.equal(normalizeLanguagePath("/en/", "pl", ["pl", "en"]), "/");
  assert.equal(languageHomePath("en", ["pl", "en"]), "/en/");
  assert.equal(languageHomePath("pl", ["pl", "en"]), "/");
});

test("static navigation adds a slash only to configured language roots", () => {
  assert.equal(canonicalLanguageRootPath("/en?source=menu#top", ["pl", "en"]), "/en/?source=menu#top");
  for (const path of ["/en/", "/en/shop", "/shop", "https://example.com/en", "//example.com/en", "#menu"]) {
    assert.equal(canonicalLanguageRootPath(path, ["pl", "en"]), path);
  }
});
