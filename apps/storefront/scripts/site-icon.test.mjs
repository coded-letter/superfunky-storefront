import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { replaceSiteIconLinks, selfHostSiteIcon, siteIconRedirects } from "./site-icon.mjs";

test("self-hosts the CMS icon on the storefront origin", async () => {
  const dir = await mkdtemp(join(tmpdir(), "icon-"));
  const fetchImpl = async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });
  assert.equal(await selfHostSiteIcon("https://admin.example.com/i.png", dir, fetchImpl), "/site-icon.png");
  assert.equal((await readFile(join(dir, "site-icon.png"))).length, 3);
});

test("falls back to empty when download fails or type is unsupported", async () => {
  const dir = await mkdtemp(join(tmpdir(), "icon-"));
  assert.equal(await selfHostSiteIcon("https://x.test/i.png", dir, async () => new Response("", { status: 404 })), "");
  assert.equal(await selfHostSiteIcon("https://x.test/i", dir, async () => new Response("x", { headers: { "content-type": "text/html" } })), "");
  assert.equal(await selfHostSiteIcon("https://x.test/i.png", dir, async () => new Response("x", { headers: { "content-type": "text/html" } })), "");
  assert.equal(await selfHostSiteIcon("", dir), "");
});

test("replaces default icon links in html", () => {
  const html = '<head><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/a.png"></head>';
  const out = replaceSiteIconLinks(html, "/site-icon.png");
  assert.doesNotMatch(out, /favicon\.ico/);
  assert.match(out, /rel="icon" type="image\/png" href="\/site-icon\.png"/);
});

test("configured favicon and Apple assets replace old icons without overwriting each other", async () => {
  const dir = await mkdtemp(join(tmpdir(), "icon-roles-"));
  const png = async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });
  const base = await selfHostSiteIcon("https://x.test/base.png", dir, png);
  const apple = await selfHostSiteIcon("https://x.test/apple.png", dir, png, "site-apple-touch");
  assert.equal(base, "/site-icon.png");
  assert.equal(apple, "/site-apple-touch.png");
  const assets = { svg: "/site-favicon-svg.svg", ico: "/site-favicon-ico.ico", apple };
  const html = replaceSiteIconLinks('<head><link rel="apple-touch-icon-precomposed" href="/old.png"></head>', base, undefined, assets);
  assert.doesNotMatch(html, /old\.png/);
  assert.match(html, /rel="icon" type="image\/x-icon" href="\/site-favicon-ico\.ico"/);
  assert.match(html, /rel="icon" type="image\/svg\+xml" href="\/site-favicon-svg\.svg"/);
  assert.match(html, /rel="apple-touch-icon" href="\/site-apple-touch\.png"/);
  const rules = siteIconRedirects(base, assets);
  assert.ok(rules.includes("/favicon.ico  /site-favicon-ico.ico  200!"));
  assert.ok(rules.includes("/apple-touch-icon.png  /site-apple-touch.png  200!"));
  assert.ok(rules.includes("/icons/app/icon.svg  /site-favicon-svg.svg  200!"));
  assert.ok(rules.includes("/icons/app/icon-192.png  /site-icon.png  200!"));
});

test("old configurations retain their single-icon links and redirects", () => {
  const html = replaceSiteIconLinks("<head></head>", "/site-icon.png");
  assert.match(html, /rel="icon" type="image\/png" href="\/site-icon\.png"/);
  assert.match(html, /rel="apple-touch-icon" href="\/site-icon\.png"/);
  assert.ok(siteIconRedirects("/site-icon.png").includes("/favicon.ico  /site-icon.png  200!"));
  assert.deepEqual(siteIconRedirects(""), []);
});
