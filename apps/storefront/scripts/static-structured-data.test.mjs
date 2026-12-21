import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildStaticStructuredData, staticBreadcrumbs } from "./static-structured-data.mjs";
import { buildProductStructuredData } from "../src/lib/productJsonLd.mjs";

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
  assert.deepEqual(data, buildProductStructuredData({
    base, currency: "USD",
    product: { gallery: [], card: { priceAmount: 10, inStock: false, variations: [{ priceAmount: 10 }, { priceAmount: 30 }] } },
  }));
});

test("products without a price or rating omit offers and aggregateRating", () => {
  const data = buildStaticStructuredData({
    route: { type: "SimpleProduct" }, base, currency: "EUR", absoluteUrl: abs,
    value: { gallery: [], card: { engagementRating: { average: null, count: 0 } } },
  });
  assert.equal(data.offers, undefined);
  assert.equal(data.aggregateRating, undefined);
});

test("product offers persist from static snapshot into runtime and reflect refreshed data", () => {
  const product = {
    name: "Shirt", gallery: [], brands: [{ name: "Acme" }],
    card: { priceAmount: 19.9, stockStatus: "IN_STOCK", variations: [] },
  };
  const staticData = buildStaticStructuredData({
    route: { type: "SimpleProduct" }, base, currency: "EUR", absoluteUrl: abs, value: product,
  });
  const runtimeData = buildProductStructuredData({ base, product, currency: "EUR" });
  assert.deepEqual(runtimeData, staticData);
  const refreshed = buildProductStructuredData({
    base, currency: "EUR", product: { ...product, card: { ...product.card, priceAmount: 22, stockStatus: "OUT_OF_STOCK" } },
  });
  assert.equal(refreshed.offers.price, 22);
  assert.equal(refreshed.offers.availability, "https://schema.org/OutOfStock");
  assert.equal(buildProductStructuredData({
    base, currency: "EUR", product: { ...product, card: { ...product.card, priceAmount: null } },
  }).offers, undefined);
  const page = readFileSync(new URL("../src/pages/ProductMockupPage.tsx", import.meta.url), "utf8");
  assert.match(page, /refineJsonLd=\{\(node\) => buildProductStructuredData\(\{ base: node, product, currency: baseCurrency, merchantPolicy:/);
});

test("configured shipping matches static and hydrated product schema only for known physical offers", () => {
  const merchantPolicy = { returns: null, shipping: [
    { "@type": "OfferShippingDetails", shippingRate: { value: 0, currency: "EUR" }, deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 1, unitCode: "DAY" },
      transitTime: { "@type": "QuantitativeValue", minValue: 1, maxValue: 3, unitCode: "DAY" },
    } },
    { "@type": "OfferShippingDetails", shippingRate: { value: 12, currency: "PLN" } },
  ] };
  const product = { name: "Shirt", gallery: [], requiresShipping: true, card: { commerceProductType: "simple", priceAmount: 19 } };
  const args = { base, currency: "EUR", merchantPolicy, product };
  const runtime = buildProductStructuredData(args);
  const initial = buildStaticStructuredData({ route: { type: "SimpleProduct" }, base, currency: "EUR", merchantPolicy, value: product });
  assert.deepEqual(initial, runtime);
  assert.equal(runtime.offers.shippingDetails[0].shippingRate.value, 0);
  assert.equal(runtime.offers.shippingDetails[0].deliveryTime.transitTime.maxValue, 3);
  assert.equal(runtime.offers.shippingDetails.length, 1);
  assert.equal(buildProductStructuredData({ ...args, currency: "USD" }).offers.shippingDetails, undefined);
  for (const change of [
    { requiresShipping: false },
    { requiresShipping: null },
    { card: { commerceProductType: "external", priceAmount: 19 } },
    { card: { commerceProductType: "variable", priceAmount: 19, variations: [{ priceAmount: 19 }, { priceAmount: 30 }] } },
    { card: { commerceProductType: "simple" } },
  ]) {
    assert.equal(buildProductStructuredData({ ...args, product: { ...product, ...change } }).offers?.shippingDetails, undefined);
  }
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
  assert.equal(data.isPartOf, undefined);
  assert.equal(data.commentCount, 2);
});

test("post headline uses the content title even when its hydration seed is unavailable", () => {
  const data = buildStaticStructuredData({
    route: { type: "Post", contentTitle: "Visible title" },
    base: { "@type": "Article", name: "SEO title", headline: "Social title" },
  });
  assert.equal(data.headline, "Visible title");
  assert.equal(data.name, "SEO title");
});

test("static page breadcrumbs match visible fallback and preserve valid SEO trails", () => {
  const page = { type: "Page", path: "/about", cmsPage: { title: "About" } };
  assert.deepEqual(staticBreadcrumbs(page, ["en"]), [{ name: "Home", url: "/" }, { name: "About" }]);
  assert.deepEqual(staticBreadcrumbs({ ...page, breadcrumbs: [{ name: "Home", url: "/" }] }, ["en"]), staticBreadcrumbs(page, ["en"]));
  const plugin = [{ name: "Home", url: "/" }, { name: "Company", url: "/company" }, { name: "About", url: "/about" }];
  assert.deepEqual(staticBreadcrumbs({ ...page, breadcrumbs: plugin }, ["en"]), plugin);
  assert.deepEqual(staticBreadcrumbs({ ...page, path: "/" }, ["en"]), []);
  assert.deepEqual(staticBreadcrumbs({ ...page, path: "/pl" }, ["en", "pl"]), []);
  assert.deepEqual(staticBreadcrumbs({ ...page, type: "Post" }, ["en"]), []);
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
