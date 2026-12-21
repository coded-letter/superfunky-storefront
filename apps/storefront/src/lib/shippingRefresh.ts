import { checkoutCartMatchesShippingAddress } from "./checkoutInitialization.ts";
import type { StoreApiAddress, StoreApiCart, StoreApiResponse } from "./wcStoreApi.ts";

export async function refreshShippingCart(
  address: StoreApiAddress,
  isCurrent: () => boolean,
  request: () => Promise<StoreApiResponse<StoreApiCart>>,
): Promise<{ kind: "updated"; cart: StoreApiCart } | { kind: "error"; message: string; translationKey?: string } | { kind: "discarded" }> {
  try {
    const result = await request();
    if (!isCurrent()) return { kind: "discarded" };
    if (!result.ok) return { kind: "error", message: result.error };
    if (!checkoutCartMatchesShippingAddress(result.data, address)) {
      return { kind: "error", message: "The shipping address could not be verified. Refresh checkout to update shipping methods.", translationKey: "checkout.shipping_refresh_address_error" };
    }
    return { kind: "updated", cart: result.data };
  } catch (error) {
    if (!isCurrent()) return { kind: "discarded" };
    return error instanceof Error
      ? { kind: "error", message: error.message }
      : { kind: "error", message: "Shipping methods could not be refreshed.", translationKey: "checkout.shipping_refresh_error" };
  }
}
