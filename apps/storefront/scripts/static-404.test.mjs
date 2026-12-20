import assert from "node:assert/strict";
import test from "node:test";
import {
  cmsNotFoundRouteRules,
  homepageAliasRules,
  isCmsNotFoundRoute,
  renderFallbackNotFoundHtml,
  renderNotFoundSeoHead,
  selectCmsNotFoundRoute,
} from "./static-404.mjs";

const routes = [
  { path: "/4o4", type: "Page", lang: "pl" },
  { path: "/en/404-2", type: "Page", lang: "en" },
  { path: "/about", type: "Page", lang: "pl" },
];

test("detects editable CMS 404 pages by slug", () => {
  assert.equal(isCmsNotFoundRoute(routes[0]), true);
  assert.equal(isCmsNotFoundRoute(routes[1]), true);
  assert.equal(isCmsNotFoundRoute(routes[2]), false);
});

test("selects the 404 page per language and null when missing", () => {
  assert.equal(selectCmsNotFoundRoute(routes, "en", "pl")?.path, "/en/404-2");
  assert.equal(selectCmsNotFoundRoute(routes, "pl", "pl")?.path, "/4o4");
  assert.equal(selectCmsNotFoundRoute([], "pl", "pl"), null);
});

test("blocks the homepage alias for every language", () => {
  assert.ok(homepageAliasRules(["pl", "en"]).includes("/en/homepage  /404.html  404!"));
});

test("known CMS 404 paths return 404 and use their language's generated document", () => {
  assert.deepEqual(cmsNotFoundRouteRules(routes, ["pl", "en"], "pl"), [
    "/4o4  /404.html  404!",
    "/en/404-2  /en/404.html  404!",
  ]);
  assert.deepEqual(cmsNotFoundRouteRules([
    ...routes,
    { path: "/en/404-2/", type: "Page", lang: "en" },
    { path: "/../404", type: "Page", lang: "en" },
    { path: "/fr/404", type: "Page", lang: "fr" },
  ], ["pl", "en"], "pl"), [
    "/4o4  /404.html  404!",
    "/en/404-2  /en/404.html  404!",
    "/fr/404  /404.html  404!",
  ]);
});

test("CMS 404 document SEO cannot inherit an indexable canonical page", () => {
  const head = renderNotFoundSeoHead("Site <name>");
  assert.match(head, /404 · Site &lt;name&gt;/);
  assert.match(head, /name="apple-mobile-web-app-title" content="Site &lt;name&gt;"/);
  assert.match(head, /name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(head, /canonical|application\/ld\+json|og:url/);
});

test("fallback page is branded, escaped, noindex and script-free", () => {
  const html = renderFallbackNotFoundHtml({ siteName: "A<b>", themeCss: ":root{--brand-600:1 2 3}" });
  assert.match(html, /--brand-600:1 2 3/);
  assert.match(html, /noindex/);
  assert.match(html, /A&lt;b&gt;/);
  assert.doesNotMatch(html, /<script/);
});
