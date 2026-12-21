import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { composeNetlifyRedirects, validateNetlifyHeaders, validateNetlifyRedirects } from "./netlify-config.mjs";

test("validates and preserves raw Netlify redirect rules", () => {
  const rules = "# custom routes\n/old-path  /new-path  301!\n/shop/*  https://shop.example/:splat  302  Country=US\n";
  assert.equal(validateNetlifyRedirects(rules), rules);
  assert.equal(validateNetlifyRedirects(""), "");
});

test("full-domain redirects precede all generated rules without changing them", () => {
  const custom = [
    "http://e-multicontent.pl/* https://e-multicontent.com/:splat 301!",
    "https://e-multicontent.pl/* https://e-multicontent.com/:splat 301!",
    "http://www.e-multicontent.pl/* https://e-multicontent.com/:splat 301!",
    "https://www.e-multicontent.pl/* https://e-multicontent.com/:splat 301!",
  ].join("\n");
  const generated = [
    "/login  /auth  301",
    "/product.feed.xml  /product-feed.xml  301",
    "/old  /new  301",
    "/media/*  https://backend.example/:splat  200!",
    "/*  /app-shell.html  200",
  ];
  assert.equal(validateNetlifyRedirects(custom), custom);
  assert.equal(composeNetlifyRedirects(custom, generated), `${custom}\n${generated.join("\n")}\n`);
  assert.equal(composeNetlifyRedirects("", generated), `${generated.join("\n")}\n`);
  assert.equal(composeNetlifyRedirects("# first\r\n/old /new 301\r\n", generated), `# first\n/old /new 301\n${generated.join("\n")}\n`);
});

test("accepts backend-supported query matchers and forced rewrite rules", () => {
  const rules = "/store id=:id /shop/:id 301\n/api/* /.netlify/functions/:splat 200!\n/old /new\n";
  assert.equal(validateNetlifyRedirects(rules), rules);
});

test("rejects malformed, oversized, and control-character redirect rules", () => {
  assert.throws(() => validateNetlifyRedirects("old-path /new-path 301"), /source path and destination/);
  assert.throws(() => validateNetlifyRedirects("/old /new nope"), /invalid redirect status/);
  assert.throws(() => validateNetlifyRedirects("ftp://example.com/* /new 301"), /source path and destination/);
  assert.throws(() => validateNetlifyRedirects("/old /new 301 invalid-option"), /invalid redirect option/);
  assert.throws(() => validateNetlifyRedirects(`/old /new 301\n${"x".repeat(4097)}`), /4 KB line limit/);
  assert.throws(() => validateNetlifyRedirects(`/old /new 301\n${"x".repeat(66_000)}`), /64 KB limit/);
  assert.throws(() => validateNetlifyRedirects("/old /new 301\u0000"), /control characters/);
});

test("validates raw Netlify headers in path blocks", () => {
  const headers = "/*\n  X-Frame-Options: SAMEORIGIN\n  Cache-Control: public, max-age=0\n/private/*\n  X-Robots-Tag: noindex\n";
  assert.equal(validateNetlifyHeaders(headers), headers);
  assert.equal(validateNetlifyHeaders(""), "");
  assert.throws(() => validateNetlifyHeaders("  X-Frame-Options: DENY"), /following a path/);
  assert.throws(() => validateNetlifyHeaders("/private\nX-Robots-Tag: noindex"), /path beginning with \//);
  assert.throws(() => validateNetlifyHeaders("/private\n  Bad Header: nope"), /indented header/);
});

test("static generation validates and merges backend rules with generated Netlify files", async () => {
  const source = await readFile(new URL("./prerender.mjs", import.meta.url), "utf8");
  assert.match(source, /staticGenerationConfig\.netlifyRedirects = validateNetlifyRedirects/);
  assert.match(source, /staticGenerationConfig\.netlifyHeaders = validateNetlifyHeaders/);
  const customRedirects = source.indexOf("return composeNetlifyRedirects(staticGenerationConfig.netlifyRedirects, [");
  const generatedRedirects = source.indexOf('"/login  /auth  301"', customRedirects);
  const cmsNotFoundRules = source.indexOf("...cmsNotFoundRouteRules(routes, configuredLanguageCodes, defaultLanguage)", generatedRedirects);
  const artifactRules = source.indexOf("artifactProxyRedirects(artifactDelivery.manifest, artifactDelivery.origin)", generatedRedirects);
  const spaFallback = source.indexOf('"/*  /app-shell.html  200"', generatedRedirects);
  assert.ok(customRedirects >= 0 && generatedRedirects > customRedirects && spaFallback > generatedRedirects, "custom redirects must precede generated rules and the SPA fallback");
  assert.ok(cmsNotFoundRules > generatedRedirects && cmsNotFoundRules < artifactRules && artifactRules < spaFallback, "known 404s must precede artifact and SPA rewrites");
  assert.match(source, /renderRoute\(cmsRoute, \{ notFoundDocument: true \}\)/);
  assert.match(source, /"X-Frame-Options"/, "generated baseline security headers must remain present");
  assert.match(source, /\.\.\.staticGenerationConfig\.netlifyHeaders\.split/);
  assert.match(source, /resolve\(outputDirectory, "_redirects"\)/);
  assert.match(source, /resolve\(outputDirectory, "_headers"\)/);
  assert.match(source, /siteIconRedirects\(staticSiteIconHref \|\| staticChromeConfig\.iconUrl, staticSiteIcons\)/, "configured site icons must back root favicon requests");
});
