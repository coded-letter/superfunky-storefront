import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { buildBreadcrumbJsonLd, serializeJsonLd } from "../src/lib/breadcrumbJsonLd.mjs";
import { buildAuthorStructuredData, buildPostStructuredData, contentUrlOnSite } from "../src/lib/contentJsonLd.mjs";
import { buildStaticStructuredData } from "./static-structured-data.mjs";

test("breadcrumb structured data uses the storefront origin and safely serializes editor content", () => {
  const data = buildBreadcrumbJsonLd([
    { label: "Home", href: "/" },
    { label: "</script><script>bad()</script>", href: "/product-brand/acme/" },
    { label: "External", href: "https://other.example/path" },
    { label: "Current" },
  ], "https://shop.example");
  assert.equal(data.itemListElement[0].item, "https://shop.example/");
  assert.equal(data.itemListElement[1].item, "https://shop.example/product-brand/acme/");
  assert.equal(data.itemListElement[2].item, undefined);
  assert.equal(data.itemListElement[3].item, undefined);
  const dom = new JSDOM(`<script type="application/ld+json">${serializeJsonLd(data)}</script>`);
  assert.equal(dom.window.document.querySelectorAll("script").length, 1);
  assert.equal(JSON.parse(dom.window.document.querySelector("script").textContent).itemListElement[1].name, data.itemListElement[1].name);
  dom.window.close();
});

test("posts retain article details and profile URLs through static and runtime generation", () => {
  const base = { "@type": "Article", name: "SEO title", headline: "Social title", url: "https://shop.example/blog/story/" };
  const post = {
    title: "Story", author: { name: "Jane", uri: "https://cms.example/author/jane/" },
    wordCount: 400, categories: [{ name: "News", uri: "/category/news/" }, { name: "Other", uri: "/category/other/" }], tags: [{ name: "Guide" }], comments: [],
  };
  const absoluteUrl = (path) => contentUrlOnSite(path, base.url);
  const staticData = buildStaticStructuredData({ route: { type: "Post" }, base, value: post, siteName: "Shop", absoluteUrl });
  const runtime = buildPostStructuredData({ base, post, siteName: "Shop", absoluteUrl });
  assert.deepEqual(runtime, staticData);
  assert.equal(runtime.headline, "Story");
  assert.equal(runtime.name, "SEO title");
  assert.equal(runtime.author.url, "https://shop.example/author/jane/");
  assert.equal(runtime.publisher.name, "Shop");
  assert.equal(runtime.wordCount, 400);
  assert.deepEqual(runtime.articleSection, ["News", "Other"]);
  assert.deepEqual(runtime.isPartOf, [{
    "@type": "CreativeWorkSeries",
    "@id": "https://shop.example/category/news/#series",
    name: "News",
    url: "https://shop.example/category/news/",
  }]);
  assert.equal(runtime.isPartOf[0].aggregateRating, undefined);
  const secondPost = buildPostStructuredData({ base, post: { ...post, title: "Another" }, absoluteUrl });
  assert.equal(secondPost.isPartOf[0]["@id"], runtime.isPartOf[0]["@id"]);
  const withoutCategory = buildPostStructuredData({ base, post: { ...post, categories: [] }, absoluteUrl });
  assert.equal(withoutCategory.isPartOf, undefined);
  const withWebsite = buildPostStructuredData({ base: { ...base, isPartOf: { "@type": "WebSite", name: "Shop" } }, post, absoluteUrl });
  assert.equal(withWebsite.isPartOf[0]["@type"], "WebSite");
  assert.equal(withWebsite.isPartOf[1]["@type"], "CreativeWorkSeries");
  const page = readFileSync(new URL("../src/pages/PostMockupPage.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /itemScope|itemProp="(?:headline|articleBody)"/);
  assert.equal(contentUrlOnSite("javascript:alert(1)", base.url), undefined);
  assert.equal(contentUrlOnSite("/author/jane/", undefined), undefined);
  const missingAuthor = buildPostStructuredData({ base, post: { ...post, author: { id: "unknown", name: "Unknown author" } } });
  assert.equal(missingAuthor.author, undefined);
  const explicitAuthor = buildPostStructuredData({
    base: { ...base, author: { "@type": "Person", name: "Editor" } },
    post: { ...post, author: { id: "unknown", name: "Unknown author" } },
  });
  assert.equal(explicitAuthor.author.name, "Editor");
});

test("author profile structured data retains its Person entity after hydration", () => {
  const base = { "@type": "ProfilePage", name: "Jane — Author", url: "https://shop.example/author/jane/", author: { name: "Jane" } };
  const author = { name: "Jane", bio: "Writer", avatarUrl: "https://shop.example/jane.jpg" };
  const saved = buildStaticStructuredData({ route: { type: "User" }, base, value: author });
  const runtime = buildAuthorStructuredData({ base, author });
  assert.deepEqual(runtime, saved);
  assert.deepEqual(runtime.mainEntity, {
    "@type": "Person", name: "Jane", url: base.url, description: "Writer", image: author.avatarUrl,
  });
  assert.equal(runtime.author, undefined);
});

test("runtime uses visible fallback breadcrumbs only when CMS breadcrumbs are missing", () => {
  for (const [file, value] of [
    ["ProductMockupPage.tsx", "product"],
    ["ProductTaxonomyArchivePage.tsx", "archive"],
    ["PostMockupPage.tsx", "post"],
    ["PostTaxonomyArchivePage.tsx", "archive"],
  ]) {
    const source = readFileSync(new URL(`../src/pages/${file}`, import.meta.url), "utf8");
    assert.ok(source.includes(`includeStructuredData={${value}.seo.breadcrumbs.length < 2}`), file);
  }
  const seo = readFileSync(new URL("../../../packages/ui/src/seo/Seo.tsx", import.meta.url), "utf8");
  const cmsPage = readFileSync(new URL("../src/components/CmsPageContent.tsx", import.meta.url), "utf8");
  assert.match(cmsPage, /includeStructuredData=\{page\.seo\.breadcrumbs\.length < 2\}/);
  assert.doesNotMatch(seo, /hrefLang="x-default"/);
  assert.match(seo, /JSON\.stringify\(value\)\.replace\(\/<\/g, "\\\\u003c"\)/);
  assert.match(seo, /serializeJsonLd\(breadcrumbJsonLd\)/);
  assert.match(seo, /serializeJsonLd\(refineJsonLd \? refineJsonLd\(pageJsonLd\) : pageJsonLd\)/);
});
