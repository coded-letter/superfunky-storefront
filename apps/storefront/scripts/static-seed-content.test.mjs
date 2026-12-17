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

test("product archives (including brands) list products without price or stock", () => {
  const html = renderStaticSeedContent("ProductBrand", {
    taxonomy: "brand",
    descriptionHtml: "<p>Brand story</p>",
    products: [{ name: "Shirt", href: "/product/shirt/", priceLabel: "$10", inStock: true }],
  });
  assert.match(html, /Brand story/);
  assert.match(html, /<a href="\/product\/shirt\/">Shirt<\/a>/);
  assert.doesNotMatch(html, /\$10|in stock|stock/i);
});

test("product pages render descriptions and attributes but never price or stock", () => {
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
  assert.doesNotMatch(html, /\$10|stock/i);
});

test("author archives render bio and posts", () => {
  const html = renderStaticSeedContent("User", { bio: "Hi", posts: [{ title: "P", slug: "p" }] });
  assert.match(html, /Hi/);
  assert.match(html, /\/blog\/p\//);
});
