import assert from "node:assert/strict";
import test from "node:test";
import { buildProductStructuredData } from "./productJsonLd.mjs";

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
