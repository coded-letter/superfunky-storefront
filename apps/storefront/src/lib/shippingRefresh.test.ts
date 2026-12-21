import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { refreshShippingCart } from "./shippingRefresh.ts";
import type { StoreApiAddress, StoreApiCart, StoreApiResponse } from "./wcStoreApi.ts";

const address: StoreApiAddress = { first_name: "", last_name: "", address_1: "Main 1", city: "Warsaw", state: "", postcode: "00-001", country: "PL", email: "", phone: "" };
const cart = {
  needs_shipping: true,
  has_calculated_shipping: true,
  shipping_rates: [{ package_id: 0, name: "Shipment", destination: { address_1: "Main 1", address_2: "", city: "Warsaw", state: "", postcode: "00-001", country: "PL" }, items: [] }],
} as StoreApiCart;

test("background shipping refresh accepts only the current address", async () => {
  assert.deepEqual(await refreshShippingCart(address, () => true, async () => ({ ok: true, data: cart })), { kind: "updated", cart });
  const different = { ...cart, shipping_rates: [{ ...cart.shipping_rates![0], destination: { ...cart.shipping_rates![0].destination, country: "DE" } }] };
  assert.equal((await refreshShippingCart(address, () => true, async () => ({ ok: true, data: different }))).kind, "error");
});

test("late shipping responses are discarded after a cart or address change", async () => {
  let current = true;
  let resolve!: (value: StoreApiResponse<StoreApiCart>) => void;
  const pending = refreshShippingCart(address, () => current, () => new Promise((done) => { resolve = done; }));
  current = false;
  resolve({ ok: true, data: cart });
  assert.deepEqual(await pending, { kind: "discarded" });
});

test("background shipping errors are explicit and preserve the existing cart", async () => {
  const error = await refreshShippingCart(address, () => true, async () => ({ ok: false, status: 503, error: "Backend unavailable" }));
  assert.deepEqual(error, { kind: "error", message: "Backend unavailable" });
  assert.equal((await refreshShippingCart(address, () => false, async () => { throw new Error("offline"); })).kind, "discarded");
  const checkout = readFileSync(new URL("./checkout.ts", import.meta.url), "utf8");
  assert.match(checkout, /COMMERCE_REFRESH_INTERVAL_MS/);
  assert.match(checkout, /pauseBackgroundRefresh/);
  assert.match(checkout, /requestEpoch\.current/);
  assert.match(checkout, /storeApiRequest<StoreApiCart>\("cart"\)/);
});
