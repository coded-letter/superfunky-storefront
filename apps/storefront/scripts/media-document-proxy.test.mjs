import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mediaDocumentProxyRule, registerPublicMediaProxyRoute } from "./media-document-proxy.mjs";

const prerenderSource = readFileSync(new URL("prerender.mjs", import.meta.url), "utf8");

for (const [label, baseUrl, expectedUploads] of [
  ["root", "https://backend.example/", "https://backend.example/wp-content/uploads/"],
  ["subdirectory", "https://backend.example/aqua-bar-wp/", "https://backend.example/aqua-bar-wp/wp-content/uploads/"],
]) {
  test(`uploads and opaque media routes use the ${label} WordPress installation`, () => {
    assert.equal(
      mediaDocumentProxyRule(baseUrl),
      `/wp-content/uploads/*  ${expectedUploads}:splat  200`,
    );
    const routes = new Map();
    for (const filename of ["sheet-1.pdf", "report.docx", "archive.zip", "file.custom"]) {
      const original = `/wp-content/uploads/2026/11/${filename}?download=1#page=2`;
      const publicUrl = registerPublicMediaProxyRoute(original, baseUrl, routes);
      assert.match(publicUrl, /^\/media\/[a-f0-9]{64}\//);
      assert.ok(publicUrl.endsWith(`/${filename}?download=1#page=2`));
      assert.equal(routes.get(publicUrl.split("?")[0]), `${expectedUploads}2026/11/${filename}`);
      assert.equal(registerPublicMediaProxyRoute(original, baseUrl, routes), publicUrl);
    }
  });

}

test("prerender emits opaque and legacy proxy rules before the SPA fallback", () => {
  assert.match(prerenderSource, /rewriteStaticProxiedMediaUrls\(normalizeStaticShortcodes\(html, \{ placeholders \}\),/);
  assert.match(prerenderSource, /normalizeUrl: storefrontProxiedMediaUrl/);
  assert.match(prerenderSource, /mediaDocumentProxyRule\(backendBaseUrl\)/);
  assert.match(prerenderSource, /\.\.\.opaqueMediaProxy,\s+\.\.\.mediaDocumentProxy,/);
  assert.ok(prerenderSource.indexOf("...opaqueMediaProxy") < prerenderSource.indexOf('"/*  /app-shell.html  200"'));
});
