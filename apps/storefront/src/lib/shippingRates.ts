import type { StoreApiShippingMethod, StoreApiShippingOption } from "./wcStoreApi";

export type DisplayShippingMethod = {
  id: string;
  label: string;
  eta: string;
  price: number;
  packageId?: number;
  rateId?: string;
  selected?: boolean;
  disabled?: boolean;
  hasDeliveryEstimate?: boolean;
};

export const DEFAULT_FREE_SHIPPING_METHOD: DisplayShippingMethod = {
  id: "fallback-free-shipping",
  label: "Free shipping",
  eta: "Standard delivery",
  price: 0,
};

function packageRates(option: StoreApiShippingOption): StoreApiShippingMethod[] {
  return option.shipping_rates ?? option.shipping_methods ?? [];
}

type TranslateShipping = (key: string, replacements?: Record<string, string | number>) => string;

function deliveryEstimate(method: StoreApiShippingMethod, translate?: TranslateShipping): string {
  const min = method.meta_data?.find(({ key }) => key === "funkycommerce_delivery_min_days")?.value;
  const max = method.meta_data?.find(({ key }) => key === "funkycommerce_delivery_max_days")?.value;
  const validDay = (value: unknown) => typeof value === "string" && /^(0|[1-9]\d{0,2})$/.test(value) && Number(value) <= 365;
  if (translate && validDay(min) && validDay(max) && Number(min) <= Number(max)) {
    return translate("checkout.shipping_estimate", { days: min === max ? String(min) : `${min}–${max}` });
  }
  const saved = method.meta_data?.find(({ key }) => key === "funkycommerce_delivery_estimate")?.value;
  return method.delivery_time || (typeof saved === "string" ? saved : "") || method.description
    || (translate ? translate("checkout.shipping_estimate_placeholder") : "Estimated delivery time");
}

/** Flattens the live rates from every WooCommerce shipping package. */
export function mapShippingOptionsToDisplayMethods(
  backendOptions: StoreApiShippingOption[] | null | undefined,
  fallbackMethods: DisplayShippingMethod[] = [],
  currencyMinorUnit = 0,
  includeTax = false,
  translate?: TranslateShipping,
): DisplayShippingMethod[] {
  if (!backendOptions?.length) return fallbackMethods;

  const allMethods = backendOptions.flatMap((option) =>
    packageRates(option).flatMap((method) => {
      const rateId = method.rate_id || method.rate || method.id;
      if (!rateId) return [];

      return [{
        id: rateId,
        label: method.name,
        eta: deliveryEstimate(method, translate),
        // Store API rate prices exclude tax; `taxes` is the tax on top of them.
        price: ((Number.parseFloat(method.price) || 0) + (includeTax ? Number.parseFloat(method.taxes ?? "") || 0 : 0)) / 10 ** currencyMinorUnit,
        packageId: option.package_id,
        rateId,
        selected: method.selected === true,
        disabled: method.choice_disabled === true,
        ...(method.delivery_time || method.meta_data?.some(({ key, value }) =>
          key === "funkycommerce_delivery_estimate" && typeof value === "string" && value.trim())
          ? { hasDeliveryEstimate: true }
          : {}),
      }];
    }),
  );

  return allMethods.length > 0 ? allMethods : fallbackMethods;
}

/** Finds the first zero-cost rate from the available WooCommerce packages. */
export function findFreeShippingMethod(
  options: StoreApiShippingOption[],
): StoreApiShippingMethod | null {
  for (const option of options) {
    for (const method of packageRates(option)) {
      if (Number.parseFloat(method.price) === 0) return method;
    }
  }
  return null;
}
