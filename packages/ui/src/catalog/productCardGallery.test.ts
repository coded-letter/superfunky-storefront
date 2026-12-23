import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const productCard = readFileSync(new URL("./ProductCard.tsx", import.meta.url), "utf8");
const productGallery = readFileSync(new URL("./ProductGallery.tsx", import.meta.url), "utf8");
const productImageLightbox = readFileSync(new URL("./ProductImageLightbox.tsx", import.meta.url), "utf8");
const quickView = readFileSync(new URL("./ProductQuickViewModal.tsx", import.meta.url), "utf8");

test("product card galleries scroll fixed square thumbnails without compressing them", () => {
  assert.match(productCard, /snap-x snap-mandatory gap-1\.5 overflow-x-auto overscroll-x-contain/);
  assert.match(productCard, /h-12 w-12 shrink-0 snap-start/);
  assert.match(productCard, /sizes="3rem" className="block !h-full !w-full object-cover"/);
});

test("all card variants use the shared two-line title", () => {
  assert.equal((productCard.match(/sf-product-card-title/g) || []).length, 2);
  assert.match(productCard, /line-clamp-2/);
  assert.equal((productCard.match(/max-h-\[3em\]/g) || []).length, 2);
  assert.equal((productCard.match(/\[overflow-wrap:anywhere\]/g) || []).length, 2);
  const styles = readFileSync(new URL("../../../../apps/storefront/src/styles.css", import.meta.url), "utf8");
  assert.match(styles, /\.sf-product-card \.sf-product-card-title,[\s\S]*?\[data-static-product-list\] h3\s*\{[^}]*max-height:\s*3em;[^}]*overflow-wrap:\s*anywhere;/);
});

test("cached cards and their quick view gate purchase actions until verified", () => {
  assert.match(productCard, /if \(!allowPurchaseActions\) return/);
  assert.match(productCard, /disabled=\{!allowPurchaseActions \|\| isAtStockLimit\}/);
  assert.match(productCard, /<ProductQuickViewModal product=\{product\} allowPurchaseActions=\{allowPurchaseActions\}/);
  assert.match(productCard, /selectedVariation \? selectedVariation\.priceAmount : product\.priceAmount/);
  assert.match(productCard, /priceRangeLabel: selectedVariation \? undefined : convertedRangeLabel/);
  assert.match(productCard, /variationPriceAmounts: selectedVariation \? \[\] : variationAmounts/);
  assert.match(quickView, /disabled=\{!allowPurchaseActions \|\| isAtStockLimit \|\| product\.inStock === false\}/);
  assert.match(quickView, /if \(!allowPurchaseActions \|\| isAtStockLimit \|\| product\.inStock === false \|\| !hasPrice\) return/);
});

test("product gallery and lightbox preserve full image aspect ratios", () => {
  assert.match(productGallery, /className="absolute inset-0 block h-full w-full object-contain"/);
  assert.match(productImageLightbox, /className=\{isVectorImage\s*\?\s*"block h-\[75vh\] w-full max-w-full object-contain"\s*:\s*"block h-auto max-h-\[75vh\] w-auto max-w-full object-contain"\}/);
  assert.doesNotMatch(productImageLightbox, /grid aspect-square w-full select-none/);
});
