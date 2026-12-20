import type { StoreApiCart } from "./wcStoreApi.ts";

export function checkoutCartPricesMatch(shown: StoreApiCart | null, current: StoreApiCart): boolean {
  if (!shown || !shown.items || !current.items || !shown.totals || !current.totals) return false;
  const totals = (cart: StoreApiCart) => [
    cart.totals.currency_code,
    cart.totals.currency_minor_unit,
    cart.totals.total_items,
    cart.totals.total_items_tax,
    cart.totals.total_discount,
    cart.totals.total_discount_tax,
    cart.totals.total_shipping,
    cart.totals.total_shipping_tax,
    cart.totals.total_fees,
    cart.totals.total_fees_tax,
    cart.totals.total_tax,
    cart.totals.total_price,
  ];
  const lines = (cart: StoreApiCart) => (cart.items ?? []).map((item) => [
    item.key, item.id, item.quantity, item.prices?.price ?? item.price,
    item.totals?.line_subtotal, item.totals?.line_subtotal_tax,
  ]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return JSON.stringify(totals(shown)) === JSON.stringify(totals(current))
    && JSON.stringify(lines(shown)) === JSON.stringify(lines(current));
}
