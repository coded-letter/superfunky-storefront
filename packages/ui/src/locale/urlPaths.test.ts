import assert from "node:assert/strict";
import test from "node:test";
import { normalizeLanguagePath } from "./urlPaths.ts";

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
