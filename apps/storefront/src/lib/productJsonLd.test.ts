import assert from "node:assert/strict";
import test from "node:test";
import { buildProductStructuredData, withPostRating, aggregateRatingFor, reviewNodes } from "./productJsonLd.mjs";

test("runtime product JSON-LD carries offers, brand and rating", () => {
  const data = buildProductStructuredData({
    base: { "@type": "ItemPage", url: "https://shop.test/p/" },
    currency: "PLN",
    product: {
      name: "Nuts",
      sku: "N1",
      gallery: [{ sourceUrl: "https://shop.test/a.webp" }],
      brands: [{ name: "Brand" }],
      card: { priceAmount: 12.5, stockStatus: "IN_STOCK", engagementRating: { average: 4.5, count: 3 } },
    },
  }) as Record<string, any>;
  assert.equal(data["@type"], "Product");
  assert.equal(data.offers.price, 12.5);
  assert.equal(data.offers.priceCurrency, "PLN");
  assert.equal(data.offers.availability, "https://schema.org/InStock");
  assert.equal(data.aggregateRating.ratingCount, 3);
  assert.equal(data.offers.itemCondition, undefined);
  assert.equal(data.productID, "N1");
});

test("product identifier uses a canonical URL when the SKU is absent", () => {
  const data = buildProductStructuredData({
    base: { name: "Product", url: "https://shop.test/product/a/" },
    product: { card: {}, sku: "  " }, currency: "EUR",
  }) as Record<string, unknown>;
  assert.equal(data.productID, "https://shop.test/product/a/");
  assert.equal(data.sku, undefined);
});

test("product structured data includes the featured image before unique gallery images", () => {
  const data = buildProductStructuredData({
    base: { name: "Product" }, currency: "EUR",
    product: {
      name: "Product", card: { imageUrl: "https://shop.test/featured.jpg" },
      gallery: [{ sourceUrl: "https://shop.test/gallery.jpg" }, { sourceUrl: "https://shop.test/featured.jpg" }],
    },
  }) as Record<string, any>;
  assert.deepEqual(data.image, ["https://shop.test/featured.jpg", "https://shop.test/gallery.jpg"]);
});

test("post ratings do not invent a CreativeWorkSeries or attach an invalid Article rating", () => {
  const node = withPostRating(
    { "@type": "BlogPosting", url: "https://x.test/p/", headline: "P", isPartOf: { "@type": "WebSite" } },
    { engagementRating: { count: 3, average: 4.5 } },
  ) as any;
  assert.equal(node.aggregateRating, undefined);
  assert.deepEqual(node.isPartOf, { "@type": "WebSite" });
  assert.equal((withPostRating({ "@type": "BlogPosting" }, {}) as any).isPartOf, undefined);
});

test("aggregate rating falls back to rated WooCommerce reviews and emits Review nodes", () => {
  const reviews = [
    { id: "1", author: "Ann", rating: 5, content: "<p>Great</p>", date: "2026-01-01", parentId: null },
    { id: "2", author: "Bob", rating: 4, content: "Good", date: "2026-01-02", parentId: "0" },
    { id: "3", author: "Reply", rating: 1, content: "x", parentId: "1" },
    { id: "pending-4", author: "Eve", rating: 1, content: "x", parentId: null },
  ];
  const rating = aggregateRatingFor({ count: 0, average: null }, reviews) as any;
  assert.equal(rating.ratingValue, 4.5);
  assert.equal(rating.ratingCount, 2);
  assert.equal(rating.reviewCount, 2);
  const nodes = reviewNodes(reviews) as any[];
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].reviewBody, "Great");
  assert.equal(aggregateRatingFor(undefined, []), undefined);
  const guest = aggregateRatingFor({ count: 10, average: 4 }, reviews) as any;
  assert.equal(guest.ratingCount, 10);
});
