import {
  getProductArchive,
  getProductByUriOrSlug,
  type CmsProductArchive,
  type CmsProductDetail,
  type CommerceTaxonomy,
  type CommerceTaxonomyIdentifierType,
} from "./commerce.ts";

export function createPendingRequestRegistry<T>() {
  const pending = new Map<string, Promise<T>>();
  return (key: string, fetcher: () => Promise<T>): Promise<T> => {
    const existing = pending.get(key);
    if (existing) return existing;
    const request = Promise.resolve().then(fetcher).finally(() => {
      if (pending.get(key) === request) pending.delete(key);
    });
    pending.set(key, request);
    return request;
  };
}

const requestProduct = createPendingRequestRegistry<CmsProductDetail | null>();
const requestArchive = createPendingRequestRegistry<CmsProductArchive | null>();

export function getWarmedProduct(identifier: string, languageCode: string) {
  return requestProduct(
    JSON.stringify([identifier, languageCode]),
    () => getProductByUriOrSlug(identifier, languageCode),
  );
}

export function getWarmedProductArchive(
  taxonomy: CommerceTaxonomy,
  identifier: string,
  idType: CommerceTaxonomyIdentifierType,
  languageCode: string,
  languageBackendCode: string,
  configuredLanguageCodes: readonly string[],
) {
  return requestArchive(
    JSON.stringify([taxonomy, identifier, idType, languageCode, languageBackendCode, configuredLanguageCodes]),
    () => getProductArchive(taxonomy, identifier, idType, languageCode, languageBackendCode, configuredLanguageCodes),
  );
}
