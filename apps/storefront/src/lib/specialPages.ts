import type { CmsPage } from "./pages";

// Editors may name the CMS 404 page "404" or "4o4", and Polylang translations
// commonly get a numeric suffix (e.g. "404-2").
const NOT_FOUND_SLUGS = ["404", "4o4", "404-2", "4o4-2", "404-3", "4o4-3"];

const normalizeUri = (uri: string) => `/${uri.split(/[?#]/)[0].split("/").filter(Boolean).join("/")}/`.toLowerCase();

export async function resolveLocalizedSpecialPage(
  pageSlug: string,
  languageCode: string,
  getPageByUri: (uri: string) => Promise<CmsPage | null>,
): Promise<CmsPage | null> {
  const normalizedLanguage = languageCode.toLowerCase();
  const candidateSlugs = pageSlug === "404" ? NOT_FOUND_SLUGS : [pageSlug];

  // The backend can resolve an unknown, language-prefixed URI to an unrelated page
  // (such as the front page), so only accept a page that lives at the requested URI.
  const lookupExact = async (uri: string) => {
    const page = await getPageByUri(uri);
    return page && normalizeUri(page.uri || "") === normalizeUri(uri) ? page : null;
  };

  for (const candidateSlug of candidateSlugs) {
    const localizedPage = await lookupExact(`/${normalizedLanguage}/${candidateSlug}/`);
    if (localizedPage?.languageCode === normalizedLanguage) return localizedPage;

    const defaultPage = await lookupExact(`/${candidateSlug}/`);
    if (!defaultPage) continue;
    if (defaultPage.languageCode === normalizedLanguage) return defaultPage;

    const translation = defaultPage.translations.find(
      (candidate) => candidate.languageCode === normalizedLanguage,
    );
    if (translation) {
      const translated = await lookupExact(translation.uri);
      if (translated?.languageCode === normalizedLanguage) return translated;
    }
  }

  return null;
}
