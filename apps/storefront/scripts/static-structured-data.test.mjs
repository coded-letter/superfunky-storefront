import assert from "node:assert/strict";
import test from "node:test";
import { buildStaticStructuredData } from "./static-structured-data.mjs";

const base = { "@context": "https://schema.org", "@type": "Product", name: "Shirt", url: "https://s.test/product/shirt/" };
const abs = (p) => `https://s.test${p}`;

test("products emit an Offer with last known price, availability and rating", () => {
  const data = buildStaticStructuredData({
    route: { type: "SimpleProduct" }, base, currency: "EUR", absoluteUrl: abs,
    value: {
      name: "Shirt", sku: "S1", gallery: [{ sourceUrl: "https://s.test/a.jpg" }],
      brands: [{ name: "Acme" }],
      card: { priceAmount: 19.9, stockStatus: "IN_STOCK", engagementRating: { average: 4.5, count: 12 } },
    },
  });
  assert.equal(data.offers["@type"], "Offer");
  assert.equal(data.offers.price, 19.9);
  assert.equal(data.offers.priceCurrency, "EUR");
  assert.equal(data.offers.availability, "https://schema.org/InStock");
  assert.equal(data.aggregateRating.ratingCount, 12);
  assert.equal(data.brand.name, "Acme");
  assert.equal(data.sku, "S1");
});

test("variable products emit AggregateOffer and out-of-stock maps correctly", () => {
  const data = buildStaticStructuredData({
    route: { type: "VariableProduct" }, base, currency: "USD", absoluteUrl: abs,
    value: { gallery: [], card: { priceAmount: 10, inStock: false, variations: [{ priceAmount: 10 }, { priceAmount: 30 }] } },
  });
  assert.equal(data.offers["@type"], "AggregateOffer");
  assert.equal(data.offers.lowPrice, 10);
  assert.equal(data.offers.highPrice, 30);
  assert.equal(data.offers.availability, "https://schema.org/OutOfStock");
});

test("products without a price or rating omit offers and aggregateRating", () => {
  const data = buildStaticStructuredData({
    route: { type: "SimpleProduct" }, base, currency: "EUR", absoluteUrl: abs,
    value: { gallery: [], card: { engagementRating: { average: null, count: 0 } } },
  });
  assert.equal(data.offers, undefined);
  assert.equal(data.aggregateRating, undefined);
});

test("posts emit Article details, author and publisher without an invalid aggregateRating", () => {
  const data = buildStaticStructuredData({
    route: { type: "Post" }, siteName: "Shop", currency: "EUR", absoluteUrl: abs,
    base: { "@context": "https://schema.org", "@type": "Article", name: "T", url: "https://s.test/blog/t/" },
    value: {
      title: "T", wordCount: 800, author: { name: "Jane", uri: "/author/jane/" },
      categories: [{ name: "News" }], tags: [{ name: "a" }, { name: "b" }],
      engagementRating: { average: 4, count: 3 }, comments: [{}, {}],
    },
  });
  assert.equal(data["@type"], "Article");
  assert.equal(data.author.url, "https://s.test/author/jane/");
  assert.equal(data.publisher.name, "Shop");
  assert.deepEqual(data.articleSection, ["News"]);
  assert.equal(data.keywords, "a, b");
  assert.equal(data.aggregateRating, undefined);
  assert.equal(data.commentCount, 2);
});

test("author archives are typed as ProfilePage with a Person entity", () => {
  const data = buildStaticStructuredData({
    route: { type: "User" }, currency: "EUR", absoluteUrl: abs,
    base: { "@context": "https://schema.org", "@type": "Article", name: "Dev", url: "https://s.test/author/dev/", author: { name: "Dev" } },
    value: { name: "Developer", bio: "Hi", avatarUrl: "https://s.test/a.png" },
  });
  assert.equal(data["@type"], "ProfilePage");
  assert.equal(data.mainEntity["@type"], "Person");
  assert.equal(data.mainEntity.name, "Developer");
  assert.equal(data.author, undefined);
});
