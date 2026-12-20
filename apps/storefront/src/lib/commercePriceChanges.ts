import { useEffect, useRef, useState } from "react";
import { recordTiming, timingStart } from "@funky/sdk";
import type { CmsProductArchive, CmsProductCard, CmsProductDetail } from "./commerce.ts";

function priceChanged(previous: CmsProductCard, current: CmsProductCard): boolean {
  return previous.commerceProductType === "simple" && current.commerceProductType === "simple"
    && typeof previous.priceAmount === "number"
    && Number.isFinite(previous.priceAmount)
    && previous.priceAmount > 0
    && typeof current.priceAmount === "number"
    && Number.isFinite(current.priceAmount)
    && current.priceAmount > 0
    && previous.priceAmount !== current.priceAmount;
}

export function productPricesChanged(previous: CmsProductDetail, current: CmsProductDetail): boolean {
  if (!previous.card || !current.card || previous.id !== current.id || previous.databaseId !== current.databaseId
    || previous.card.id !== previous.id || current.card.id !== current.id
    || previous.card.databaseId !== previous.databaseId || current.card.databaseId !== current.databaseId) return false;
  if (previous.card.commerceProductType !== "simple" || current.card.commerceProductType !== "simple"
    || previous.priceBehavior !== current.priceBehavior
    || !previous.currencyPrices || !current.currencyPrices
    || Object.keys(previous.currencyPrices).length > 0 || Object.keys(current.currencyPrices).length > 0) return false;
  return priceChanged(previous.card, current.card);
}

export function archivePricesChanged(previous: CmsProductArchive, current: CmsProductArchive): boolean {
  if (previous.id !== current.id || previous.databaseId !== current.databaseId || previous.taxonomy !== current.taxonomy
    || !Array.isArray(previous.products) || !Array.isArray(current.products)) return false;
  const old = new Map(previous.products.map((product) => [product.id, product]));
  return current.products.some((product) => {
    const saved = old.get(product.id);
    return Boolean(saved && Number.isSafeInteger(saved.databaseId) && saved.databaseId === product.databaseId && priceChanged(saved, product));
  });
}

export function useConfirmedPriceChange<T>(
  key: string,
  value: T | null,
  ready: boolean,
  changed: (previous: T, current: T) => boolean,
): boolean {
  const previous = useRef<{ key: string; value: T | null }>({ key, value: null });
  const [notice, setNotice] = useState<{ key: string; visible: boolean }>({ key, visible: false });
  useEffect(() => {
    if (previous.current.key !== key) {
      previous.current = { key, value: null };
    }
    if (!value) return;
    if (ready && previous.current.value && changed(previous.current.value, value)) {
      setNotice({ key, visible: true });
    }
    previous.current.value = value;
  }, [key, value, ready, changed]);
  return notice.key === key && notice.visible;
}

export function useCommerceReadinessTiming(key: string, ready: boolean): void {
  const timing = useRef<{ key: string; start: number | null; recorded: boolean }>({
    key, start: timingStart(), recorded: false,
  });
  if (timing.current.key !== key) {
    timing.current = { key, start: timingStart(), recorded: false };
  }
  useEffect(() => {
    if (ready && !timing.current.recorded) {
      recordTiming("storefront:commerce-controls-verified", timing.current.start);
      timing.current.recorded = true;
    }
  }, [key, ready]);
}
