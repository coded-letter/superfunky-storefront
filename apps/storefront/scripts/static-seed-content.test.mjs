import assert from "node:assert/strict";
import test from "node:test";
import { renderStaticSeedContent } from "./static-seed-content.mjs";

test("post taxonomy archives render description and crawlable post links", () => {
  const html = renderStaticSeedContent("Category", {
    taxonomy: "category",
    descriptionHtml: "<p>About</p>",
    posts: [{ title: "A <b>post</b>", slug: "a", excerpt: "Ex" }],
  });
  assert.match(html, /<p>About<\/p>/);
  assert.match(html, /<a href="\/blog\/a\/">A &lt;b&gt;post&lt;\/b&gt;<\/a>/);
});

test("product archives show saved prices without a premature warning or purchase controls", () => {
  const html = renderStaticSeedContent("ProductBrand", {
    taxonomy: "brand",
    descriptionHtml: "<p>Brand story</p>",
    products: [{ name: "Shirt", href: "/product/shirt/", priceLabel: "$10", inStock: true }],
  });
  assert.match(html, /Brand story/);
  assert.match(html, /<a href="\/product\/shirt\/">Shirt<\/a>/);
  assert.match(html, /\$10/);
  assert.doesNotMatch(html, /Saved price; it may have changed/);
  assert.doesNotMatch(html, /in stock|stock|<button/i);
});

test("product pages render saved prices without a premature warning or purchase controls", () => {
  const html = renderStaticSeedContent("SimpleProduct", {
    name: "Shirt",
    descriptionHtml: "<p>Long</p>",
    shortDescriptionHtml: "<p>Short</p>",
    gallery: [{ sourceUrl: "https://x.test/a.jpg", altText: "A" }],
    attributes: [{ name: "Size", options: ["S", "M"], visible: true }],
    brands: [{ name: "Acme", uri: "/brand/acme/" }],
    card: { priceLabel: "$10", inStock: true },
  });
  assert.match(html, /Long/);
  assert.match(html, /Short/);
  assert.match(html, /S, M/);
  assert.match(html, /href="\/brand\/acme\/"/);
  assert.match(html, /\$10/);
  assert.doesNotMatch(html, /Saved price; it may have changed/);
  assert.doesNotMatch(html, /stock|<button/i);
});

test("saved price labels are escaped", () => {
  const html = renderStaticSeedContent("ProductCategory", {
    taxonomy: "category",
    products: [{ name: "Shirt", priceLabel: "<bad>" }],
  });
  assert.match(html, /&lt;bad&gt;/);
  assert.doesNotMatch(html, /<bad>/);
});

test("author archives render bio and posts", () => {
  const html = renderStaticSeedContent("User", { bio: "Hi", posts: [{ title: "P", slug: "p" }] });
  assert.match(html, /Hi/);
  assert.match(html, /\/blog\/p\//);
});
