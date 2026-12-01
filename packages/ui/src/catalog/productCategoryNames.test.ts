import assert from "node:assert/strict";
import test from "node:test";
import { matchesProductCategory, productCategoryNames } from "./productCategoryNames.ts";
import type { ProductCardData } from "./ProductCard.tsx";

test("grid categories include every assignment and preserve legacy primary categories", () => {
  const product: ProductCardData = {
    id: "1",
    name: "Product",
    priceLabel: "",
    category: "Chips",
    categoryNames: ["Chips", "Słodycze"],
  };
  assert.deepEqual(productCategoryNames(product), ["Chips", "Słodycze"]);
  assert.equal(matchesProductCategory(product, "Słodycze"), true);
  assert.equal(matchesProductCategory(product, "Other"), false);
  assert.equal(matchesProductCategory(product, ""), true);
  assert.deepEqual(productCategoryNames({ ...product, categoryNames: undefined }), ["Chips"]);
  assert.deepEqual(productCategoryNames({ ...product, category: undefined, categoryNames: undefined }), []);
});
