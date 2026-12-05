import assert from "node:assert/strict";
import test from "node:test";

import {
  isStorefrontProxiedMediaPath,
  storefrontProxiedMediaUrl,
} from "./storefrontMediaAssets.ts";
import { rewriteStaticProxiedMediaUrls } from "../../scripts/media-document-proxy.mjs";

const environment = {
  backendOrigin: "https://panel.aqua-bar.pl",
  baseUrl: "https://aqua-bar.example/",
};

test("rewrites backend PDF and GLB assets to the storefront uploads proxy", () => {
  assert.equal(
    storefrontProxiedMediaUrl(
      "https://panel.aqua-bar.pl/wp-content/uploads/2026/09/vending_machine.glb?revision=2#model",
      environment,
    ),
    "/wp-content/uploads/2026/09/vending_machine.glb?revision=2#model",
  );
  assert.equal(
    storefrontProxiedMediaUrl(
      "https://panel.aqua-bar.pl/wp-content/uploads/2026/09/catalog.PDF",
      environment,
    ),
    "/wp-content/uploads/2026/09/catalog.PDF",
  );
});

test("keeps external, non-upload, and unsupported media URLs unchanged", () => {
  assert.equal(
    storefrontProxiedMediaUrl("https://cdn.example.test/vending_machine.glb", environment),
    null,
  );
  assert.equal(
    storefrontProxiedMediaUrl("https://panel.aqua-bar.pl/private/vending_machine.glb", environment),
    null,
  );
  assert.equal(
    storefrontProxiedMediaUrl(
      "https://panel.aqua-bar.pl/wp-content/uploads/2026/09/vending_machine.gltf",
      environment,
    ),
    null,
  );
  assert.equal(isStorefrontProxiedMediaPath("/wp-content/uploads/2026/09/model.glb"), true);
  assert.equal(isStorefrontProxiedMediaPath("/wp-content/uploads/2026/09/model.js"), false);
});

test("rewrites subdirectory WordPress uploads without losing their filename or suffix", () => {
  const subdirectory = {
    backendOrigin: "https://colorcloud.dev",
    backendBasePath: "/aqua-bar-wp",
    baseUrl: "https://aqua-bar.pl/pl/",
  };
  assert.equal(
    storefrontProxiedMediaUrl(
      "https://colorcloud.dev/aqua-bar-wp/wp-content/uploads/2026/11/G-Snack-Vendors-Spec-Sales-Sheet-1.pdf?download=1#page=2",
      subdirectory,
    ),
    "/wp-content/uploads/2026/11/G-Snack-Vendors-Spec-Sales-Sheet-1.pdf?download=1#page=2",
  );
  assert.equal(
    storefrontProxiedMediaUrl(
      "https://colorcloud.dev/aqua-bar-wp/wp-content/uploads/2026/11/model.glb",
      subdirectory,
    ),
    "/wp-content/uploads/2026/11/model.glb",
  );
  assert.equal(
    storefrontProxiedMediaUrl("https://colorcloud.dev/wp-content/uploads/file.pdf", subdirectory),
    null,
  );
  assert.equal(
    storefrontProxiedMediaUrl("https://colorcloud.dev/aqua-bar-wp-other/wp-content/uploads/file.pdf", subdirectory),
    null,
  );
  assert.equal(
    storefrontProxiedMediaUrl("https://cdn.example.test/aqua-bar-wp/wp-content/uploads/file.pdf", subdirectory),
    null,
  );
});

for (const [label, backendOrigin, backendBasePath] of [
  ["root", "https://panel.example.test", ""],
  ["subdirectory", "https://panel.example.test", "/wordpress"],
] as const) {
  test(`rewrites all media-library link types for a ${label} install`, () => {
    const options = {
      backendOrigin,
      backendBasePath,
      baseUrl: "https://store.example.test/pl/",
      includeAllUploads: true,
    };
    for (const filename of ["file.docx", "file.XLSX", "presentation.pptx", "archive.zip", "image.jpg", "custom.xyz", "x"]) {
      assert.equal(
        storefrontProxiedMediaUrl(`${backendOrigin}${backendBasePath}/wp-content/uploads/2026/11/${filename}?v=1#part`, options),
        `/wp-content/uploads/2026/11/${filename}?v=1#part`,
      );
    }
    assert.equal(
      storefrontProxiedMediaUrl(`${backendOrigin}${backendBasePath}/wp-content/uploads/folder/`, options),
      null,
    );
    assert.equal(
      storefrontProxiedMediaUrl(`https://external.test${backendBasePath}/wp-content/uploads/file.docx`, options),
      null,
    );
    assert.equal(
      storefrontProxiedMediaUrl(`${backendOrigin}${backendBasePath}/wp-content/uploads/photo.jpg`, {
        ...options,
        includeAllUploads: false,
      }),
      null,
    );
  });

  test(`prerendered ${label} file links use opaque proxies while embedded images stay unchanged`, () => {
    const uploads = `${backendOrigin}${backendBasePath}/wp-content/uploads/`;
    const routes = new Map();
    const html = `<a href="${uploads}2026/11/report.docx?download=1">Report</a>
      <a href="${uploads}2026/11/asset.custom">Custom</a>
      <img src="${uploads}2026/11/photo.jpg">
      <a href="https://external.test/report.docx">External</a>`;
    const rewritten = rewriteStaticProxiedMediaUrls(html, {
      backendBaseUrl: `${backendOrigin}${backendBasePath}/`,
      routes,
      normalizeUrl: storefrontProxiedMediaUrl,
      decodeAttribute: (value: string) => value,
      escapeAttribute: (value: string) => value,
    });
    assert.match(rewritten, /href="\/media\/[a-f0-9]{64}\/report\.docx\?download=1"/);
    assert.match(rewritten, /href="\/media\/[a-f0-9]{64}\/asset\.custom"/);
    assert.ok(rewritten.includes(`src="${uploads}2026/11/photo.jpg"`));
    assert.ok(rewritten.includes('href="https://external.test/report.docx"'));
    assert.deepEqual([...routes.values()].sort(), [
      `${uploads}2026/11/asset.custom`,
      `${uploads}2026/11/report.docx`,
    ]);
  });
}
