import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import type { CmsProductArchive, CmsProductCard, CmsProductDetail } from "./commerce.ts";
import { archivePricesChanged, productPricesChanged, useConfirmedPriceChange } from "./commercePriceChanges.ts";

const card = { id: "p1", databaseId: 1, commerceProductType: "simple", priceAmount: 10 } as CmsProductCard;
const product = { id: "p1", databaseId: 1, card, currencyPrices: {}, priceBehavior: "inherit" } as CmsProductDetail;
const archive = { id: "term", databaseId: 5, taxonomy: "category", products: [card] } as CmsProductArchive;

test("price notice requires a confirmed numeric price change for the same simple product", () => {
  const withCard = (next: Partial<CmsProductCard>) => ({ ...product, card: { ...card, ...next } });
  assert.equal(productPricesChanged(product, withCard({ priceAmount: 9 })), true);
  assert.equal(productPricesChanged(product, withCard({ priceAmount: 10, stockQuantity: 0, priceLabel: "10.00" })), false);
  assert.equal(productPricesChanged(product, withCard({ priceAmount: undefined })), false);
  assert.equal(productPricesChanged(product, withCard({ priceAmount: 0 })), false);
  assert.equal(productPricesChanged(product, withCard({ priceAmount: 9, commerceProductType: "variable" })), false);
  assert.equal(productPricesChanged(product, { ...withCard({ priceAmount: 9 }), id: "other" }), false);
  assert.equal(productPricesChanged(product, { ...withCard({ priceAmount: 9 }), currencyPrices: { EUR: 5 } }), false);
});

test("archive price notice checks product and taxonomy identity and ignores stock changes", () => {
  const withCard = (next: Partial<CmsProductCard>) => ({ ...archive, products: [{ ...card, ...next }] });
  assert.equal(archivePricesChanged(archive, withCard({ priceAmount: 9 })), true);
  assert.equal(archivePricesChanged(archive, withCard({ stockQuantity: 0 })), false);
  assert.equal(archivePricesChanged(archive, withCard({ priceAmount: 9, databaseId: 2 })), false);
  assert.equal(archivePricesChanged(archive, { ...withCard({ priceAmount: 9 }), id: "other" }), false);
  assert.equal(archivePricesChanged(archive, withCard({ priceAmount: 9, commerceProductType: "variable" })), false);
});

test("notice appears only after verification and resets on navigation", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  const Probe = ({ route, value, ready }: { route: string; value: CmsProductDetail; ready: boolean }) =>
    React.createElement("span", null, String(useConfirmedPriceChange(route, value, ready, productPricesChanged)));
  const render = async (route: string, value: CmsProductDetail, ready: boolean) => {
    await React.act(async () => root.render(React.createElement(Probe, { route, value, ready })));
    return dom.window.document.querySelector("span")?.textContent;
  };
  try {
    const updated = { ...product, card: { ...card, priceAmount: 9 } };
    assert.equal(await render("first", product, false), "false");
    assert.equal(await render("first", product, true), "false");
    assert.equal(await render("first", updated, true), "true");
    assert.equal(await render("second", updated, true), "false");
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, { window: oldWindow, document: oldDocument });
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});
