import { backendItemMatches } from "./cartIdentity.ts";
import type { StoreApiCart, StoreApiCartTotals } from "./wcStoreApi.ts";
import { storeApiAmount } from "./storeApiMoney.ts";

export type StoreApiDisplayTotals = {
  subtotal: number;
  discount: number;
  shipping: number;
  fees: number;
  /** Tax added on top of the other rows; zero when tax is already included in them. */
  taxAdded: number;
  /** Tax contained in the displayed rows when prices are shown tax-inclusive. */
  taxIncluded: number;
  inclusive: boolean;
  total: number;
};

/**
 * The Store API always reports `total_items`, `total_discount`, `total_shipping` and `total_fees`
 * without tax, while `prices.price` follows WooCommerce's "Display prices in the cart and checkout"
 * setting (`woocommerce_tax_display_cart`), whatever the "Prices entered with tax" setting is.
 * Comparing each taxed line's displayed price with its net and gross amounts therefore reveals the
 * display mode without a backend change.
 */
export function storeApiPricesIncludeTax(items: StoreApiCart["items"]): boolean {
  let displayed = 0;
  let net = 0;
  let gross = 0;
  for (const item of items ?? []) {
    const quantity = Math.max(1, item.quantity || 1);
    const unit = Number(item.prices?.price);
    const lineNet = Number(item.totals?.line_subtotal);
    const lineTax = Number(item.totals?.line_subtotal_tax);
    if (![unit, lineNet, lineTax].every(Number.isFinite) || lineTax <= 0) continue;
    displayed += unit * quantity;
    net += lineNet;
    gross += lineNet + lineTax;
  }
  if (gross === net) return false;
  return Math.abs(displayed - gross) < Math.abs(displayed - net);
}

export function storeApiDisplayTotals(totals: StoreApiCartTotals, items?: StoreApiCart["items"]): StoreApiDisplayTotals {
  const amount = (value: string | null | undefined) => storeApiAmount(value, totals);
  const inclusive = storeApiPricesIncludeTax(items);
  const withTax = (net: string | null | undefined, tax: string | null | undefined) =>
    amount(net) + (inclusive ? amount(tax) : 0);
  const totalTax = amount(totals.total_tax);
  return {
    subtotal: withTax(totals.total_items, totals.total_items_tax),
    discount: withTax(totals.total_discount, totals.total_discount_tax),
    shipping: withTax(totals.total_shipping, totals.total_shipping_tax),
    fees: withTax(totals.total_fees, totals.total_fees_tax),
    taxAdded: inclusive ? 0 : totalTax,
    taxIncluded: inclusive ? totalTax : 0,
    inclusive,
    total: amount(totals.total_price),
  };
}

type LocalLine = { id: string; backendProductId?: number; backendVariationId?: number };

/**
 * Unit prices exactly as WooCommerce displays them in the cart, keyed by local line id. Local lines
 * carry the *shop* price, which follows a different tax display setting, so they can disagree with
 * the Store API subtotal.
 */
export function storeApiUnitPrices(
  cart: Pick<StoreApiCart, "items" | "totals"> | null | undefined,
  localLines: LocalLine[],
): Map<string, number> {
  const result = new Map<string, number>();
  if (!cart?.items?.length) return result;
  const used = new Set<string>();
  for (const line of localLines) {
    const productId = line.backendProductId;
    if (!productId) continue;
    const variationId = line.backendVariationId && line.backendVariationId > 0 ? line.backendVariationId : null;
    const match = cart.items.find((item) => !used.has(item.key) && backendItemMatches(item, productId, variationId));
    const unit = Number(match?.prices?.price);
    if (!match || !Number.isFinite(unit)) continue;
    used.add(match.key);
    result.set(line.id, storeApiAmount(String(unit), cart.totals));
  }
  return result;
}
