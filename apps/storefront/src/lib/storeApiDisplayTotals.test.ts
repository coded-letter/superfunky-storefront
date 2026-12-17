import assert from "node:assert/strict";
import test from "node:test";
import { storeApiDisplayTotals } from "./storeApiDisplayTotals.ts";

const money = {
  currency_code: "PLN",
  currency_symbol: "zł",
  currency_minor_unit: 2,
  currency_decimal_separator: ",",
  currency_thousand_separator: " ",
  currency_prefix: "",
  currency_suffix: " zł",
};

// 3 x 22.95 gross (18.66 net + 4.29 VAT, 23%) with free shipping, no coupon.
const inclusiveTotals = {
  ...money,
  total_items: "5598",
  total_items_tax: "1287",
  total_discount: "0",
  total_discount_tax: "0",
  total_shipping: "0",
  total_shipping_tax: "0",
  total_tax: "1287",
  total_price: "6885",
};

test("tax-inclusive display adds item tax so the subtotal matches displayed prices", () => {
  const result = storeApiDisplayTotals(inclusiveTotals, [
    { key: "a", id: 1, quantity: 3, name: "x", sku: "", price: "2295", images: [], prices: { price: "2295" }, totals: { line_subtotal: "5598", line_subtotal_tax: "1287" } },
  ]);
  assert.equal(result.inclusive, true);
  assert.equal(result.subtotal, 68.85);
  assert.equal(result.taxAdded, 0);
  assert.equal(result.taxIncluded, 12.87);
  assert.equal(result.total, 68.85);
});

test("tax-exclusive display keeps net rows and adds tax separately", () => {
  const result = storeApiDisplayTotals(inclusiveTotals, [
    { key: "a", id: 1, quantity: 3, name: "x", sku: "", price: "1866", images: [], prices: { price: "1866" }, totals: { line_subtotal: "5598", line_subtotal_tax: "1287" } },
  ]);
  assert.equal(result.inclusive, false);
  assert.equal(result.subtotal, 55.98);
  assert.equal(result.taxAdded, 12.87);
  assert.equal(result.subtotal + result.taxAdded, result.total);
});

test("inclusive shipping and discounts include their tax", () => {
  const result = storeApiDisplayTotals(
    { ...inclusiveTotals, total_discount: "1000", total_discount_tax: "230", total_shipping: "1000", total_shipping_tax: "230", total_tax: "1287", total_price: "7885" },
    [{ key: "a", id: 1, quantity: 3, name: "x", sku: "", price: "2295", images: [], prices: { price: "2295" }, totals: { line_subtotal: "5598", line_subtotal_tax: "1287" } }],
  );
  assert.equal(result.discount, 12.3);
  assert.equal(result.shipping, 12.3);
});

test("untaxed carts are unchanged", () => {
  const result = storeApiDisplayTotals({ ...money, total_items: "12385", total_items_tax: "0", total_tax: "0", total_price: "12385", total_shipping: "0" }, []);
  assert.equal(result.subtotal, 123.85);
  assert.equal(result.inclusive, false);
});

for (const displayIncl of [true, false]) {
  test(`rows sum to the total with coupon, taxed shipping and fee (display ${displayIncl ? "incl" : "excl"})`, () => {
    // net 10000 + tax 2300; coupon -1000 net (-230 tax); shipping 1000 net (+230 tax); fee 500 net (+115 tax)
    const totals = {
      ...money,
      total_items: "10000", total_items_tax: "2300",
      total_discount: "1000", total_discount_tax: "230",
      total_shipping: "1000", total_shipping_tax: "230",
      total_fees: "500", total_fees_tax: "115",
      total_tax: "2415", total_price: "12915",
    };
    const unit = displayIncl ? "12300" : "10000";
    const r = storeApiDisplayTotals(totals, [
      { key: "a", id: 1, quantity: 1, name: "x", sku: "", price: unit, images: [], prices: { price: unit }, totals: { line_subtotal: "10000", line_subtotal_tax: "2300" } },
    ] as never);
    assert.equal(r.inclusive, displayIncl);
    assert.equal(Math.round((r.subtotal - r.discount + r.shipping + r.fees + r.taxAdded) * 100) / 100, 129.15);
  });
}
