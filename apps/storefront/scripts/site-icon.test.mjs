import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { replaceSiteIconLinks, selfHostSiteIcon } from "./site-icon.mjs";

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
  assert.equal(await selfHostSiteIcon("", dir), "");
});

test("replaces default icon links in html", () => {
  const html = '<head><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/a.png"></head>';
  const out = replaceSiteIconLinks(html, "/site-icon.png");
  assert.doesNotMatch(out, /favicon\.ico/);
  assert.match(out, /rel="icon" type="image\/png" href="\/site-icon\.png"/);
});
