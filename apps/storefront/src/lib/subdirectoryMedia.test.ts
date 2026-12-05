import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";

process.env.VITE_GRAPHQL_ENDPOINT = "https://colorcloud.dev/aqua-bar-wp/graphql";
const { sanitizeCmsHtml } = await import("./cmsBehaviors.ts");

test("hydrated CMS content rewrites subdirectory PDF and GLB uploads", () => {
  const dom = new JSDOM("", { url: "https://aqua-bar.pl/pl/" });
  Object.assign(globalThis, {
    DOMParser: dom.window.DOMParser,
    window: dom.window,
  });
  try {
    const root = dom.window.document.createElement("div");
    root.innerHTML = sanitizeCmsHtml(`
      <a href="https://colorcloud.dev/aqua-bar-wp/wp-content/uploads/2026/11/G-Snack-Vendors-Spec-Sales-Sheet-1.pdf?download=1#page=2">PDF</a>
      <a href="https://colorcloud.dev/aqua-bar-wp/wp-content/uploads/2026/11/report.DOCX?revision=2#section">DOCX</a>
      <a-asset-item src="https://colorcloud.dev/aqua-bar-wp/wp-content/uploads/2026/11/model.glb"></a-asset-item>
      <img src="https://colorcloud.dev/aqua-bar-wp/wp-content/uploads/2026/11/photo.jpg">
      <a href="https://colorcloud.dev/wp-content/uploads/other.pdf">Other upload</a>
    `);
    const links = root.querySelectorAll("a");
    assert.equal(links[0].getAttribute("href"), "/wp-content/uploads/2026/11/G-Snack-Vendors-Spec-Sales-Sheet-1.pdf?download=1#page=2");
    assert.equal(links[1].getAttribute("href"), "/wp-content/uploads/2026/11/report.DOCX?revision=2#section");
    assert.equal(root.querySelector("a-asset-item")?.getAttribute("src"), "/wp-content/uploads/2026/11/model.glb");
    assert.equal(root.querySelector("img")?.getAttribute("src"), "https://colorcloud.dev/aqua-bar-wp/wp-content/uploads/2026/11/photo.jpg");
    assert.equal(links[2].getAttribute("href"), "https://colorcloud.dev/wp-content/uploads/other.pdf");
  } finally {
    dom.window.close();
    Reflect.deleteProperty(globalThis, "DOMParser");
    Reflect.deleteProperty(globalThis, "window");
  }
});
