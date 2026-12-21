import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

test("policy survives SEO hydration until live configuration replaces or removes it", async () => {
  const policy = { "@type": "Organization", name: "Shop", hasMerchantReturnPolicy: { "@type": "MerchantReturnPolicy", merchantReturnDays: 14 } };
  const dom = new JSDOM(`<!doctype html><html lang="en"><head><script data-storefront-seo type="application/ld+json">${JSON.stringify(policy)}</script></head><body><div id="root"></div></body></html>`, { url: "https://shop.test/" });
  const previous = {};
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    HTMLTitleElement: dom.window.HTMLTitleElement, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (callback) => setTimeout(callback, 0), cancelAnimationFrame: clearTimeout,
  })) {
    previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const server = await createServer({ root: new URL("../", import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true } });
  try {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { HelmetProvider } = await import("react-helmet-async");
    const { Seo } = await server.ssrLoadModule("/@fs/" + new URL("../../../packages/ui/src/seo/Seo.tsx", import.meta.url).pathname);
    const { LanguageProvider } = await server.ssrLoadModule("/@fs/" + new URL("../../../packages/ui/src/locale/LanguageContext.tsx", import.meta.url).pathname);
    const { readStaticMerchantOrganization } = await import("../src/lib/staticMerchantOrganization.mjs");
    const saved = readStaticMerchantOrganization(document.head);
    const root = createRoot(document.querySelector("#root"));
    const render = (organization) => React.createElement(HelmetProvider, null, React.createElement(LanguageProvider, null, React.createElement(Seo, { title: "Home", organizationJsonLd: organization })));
    const update = async (organization) => {
      await React.act(async () => { root.render(render(organization)); });
      await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    };
    const organizations = () => [...document.head.querySelectorAll('script[type="application/ld+json"]')]
      .flatMap((script) => { const data = JSON.parse(script.textContent); return Array.isArray(data) ? data : [data]; })
      .filter((node) => node["@type"] === "Organization" && node.hasMerchantReturnPolicy);
    await update(saved);
    assert.deepEqual(organizations(), [policy]);
    const updated = { ...policy, hasMerchantReturnPolicy: { ...policy.hasMerchantReturnPolicy, merchantReturnDays: 30 } };
    await update(updated);
    assert.deepEqual(organizations(), [updated]);
    await update(undefined);
    assert.deepEqual(organizations(), []);
    await React.act(async () => root.unmount());
  } finally {
    await server.close();
    dom.window.close();
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
