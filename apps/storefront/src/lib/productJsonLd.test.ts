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
});

test("post rating nests in a CreativeWorkSeries, not on the BlogPosting", () => {
  const node = withPostRating(
    { "@type": "BlogPosting", url: "https://x.test/p/", headline: "P", isPartOf: { "@type": "WebSite" } },
    { engagementRating: { count: 3, average: 4.5 } },
  ) as any;
  assert.equal(node.aggregateRating, undefined);
  assert.equal(node.isPartOf.length, 2);
  assert.equal(node.isPartOf[1]["@type"], "CreativeWorkSeries");
  assert.ok(node.isPartOf[1].aggregateRating);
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
