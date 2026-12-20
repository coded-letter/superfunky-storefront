import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Outlet } from "react-router-dom";
import { useLanguage } from "@funky/ui";
import { getCommerceCatalog, type CmsCommerceCatalog } from "../lib/commerce";
import { useIncrementalData, type IncrementalDataState } from "@funky/sdk/react";
import { CommerceDemandContext, useCommerceDemand, useRequestCommerce } from "./commerceDemand";

const CommerceDataContext = createContext<IncrementalDataState<CmsCommerceCatalog> | null>(null);

/**
 * Catalog cache identity follows the selected storefront language. The data response
 * explicitly reports when the current Polish-only live catalog is serving another
 * storefront language, so consumers never mistake it for translated content.
 */
export function CommerceDataProvider({ children, enabled = true }: { children?: ReactNode; enabled?: boolean }) {
  const { configuredLanguageCodes, languageCode, languageBackendCode } = useLanguage();
  const normalizedLanguage = languageCode.toLowerCase();
  const { consumers, requestCatalog } = useCommerceDemand();
  const rawState = useIncrementalData(
    `commerce-data:v7:${normalizedLanguage}:${languageBackendCode}`,
    () => getCommerceCatalog(normalizedLanguage, languageBackendCode, configuredLanguageCodes),
    enabled && consumers > 0,
    { refreshSeedImmediately: true },
  );
  const state = useMemo<IncrementalDataState<CmsCommerceCatalog>>(() => ({
    ...rawState,
    isLoading: rawState.isLoading || (enabled && !rawState.data && !rawState.error),
    data: rawState.data
      ? {
          ...rawState.data,
          products: Array.isArray(rawState.data.products) ? rawState.data.products : [],
          categories: Array.isArray(rawState.data.categories) ? rawState.data.categories : [],
          tags: Array.isArray(rawState.data.tags) ? rawState.data.tags : [],
          brands: Array.isArray(rawState.data.brands) ? rawState.data.brands : [],
          reviews: Array.isArray(rawState.data.reviews) ? rawState.data.reviews : [],
          hasMoreProducts: rawState.data.hasMoreProducts === true,
        }
      : null,
  }), [rawState, enabled, consumers]);

  return (
    <CommerceDemandContext.Provider value={requestCatalog}>
      <CommerceDataContext.Provider value={state}>
        {children ?? <Outlet />}
      </CommerceDataContext.Provider>
    </CommerceDemandContext.Provider>
  );
}

export function useCommerceData(requested = true): IncrementalDataState<CmsCommerceCatalog> {
  const context = useContext(CommerceDataContext);
  useRequestCommerce(requested);
  if (!context) throw new Error("useCommerceData must be used within CommerceDataProvider");
  return context;
}
