import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkoutCartPricesMatch } from "./checkoutCartComparison.ts";
import type { StoreApiCart } from "./wcStoreApi.ts";

const cart = {
  items: [{ key: "line", id: 1, quantity: 1, prices: { price: "1000" }, totals: { line_subtotal: "1000" } }],
  totals: { currency_code: "PLN", currency_minor_unit: 2, total_items: "1000", total_price: "1000" },
} as StoreApiCart;

test("checkout compares live totals and individual line prices before submitting", () => {
  assert.equal(checkoutCartPricesMatch(cart, structuredClone(cart)), true);
  assert.equal(checkoutCartPricesMatch(null, cart), false);
  assert.equal(checkoutCartPricesMatch(cart, { ...cart, totals: { ...cart.totals, total_price: "1200" } }), false);
  assert.equal(checkoutCartPricesMatch(cart, {
    ...cart, items: [{ ...cart.items![0], prices: { price: "1200" } }],
  }), false);
  assert.equal(checkoutCartPricesMatch(cart, { ...cart, items: [] }), false);
  assert.equal(checkoutCartPricesMatch(cart, {
    ...cart, totals: { ...cart.totals, currency_code: "EUR" },
  }), false);
});

test("checkout verifies the backend cart and requires review before payment on changes", () => {
  const source = readFileSync(new URL("../pages/CheckoutMockupPage.tsx", import.meta.url), "utf8");
  assert.match(source, /await syncCartToBackend\(items, \{ verifyForCheckout: true, ignoreSuspension: true \}\)/);
  assert.match(source, /!checkoutCartPricesMatch\(checkoutCart, syncResult\.cart\)[\s\S]*?adoptCheckoutCart\(syncResult\.cart, cartRevision\)[\s\S]*?return;[\s\S]*?submitCheckoutWithAccount/);
});
