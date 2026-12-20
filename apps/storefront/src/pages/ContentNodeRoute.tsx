import { useLocation, useNavigate } from "react-router-dom";
import { useEffect, useRef } from "react";
import { useLanguage, useT } from "@funky/ui";
import { getContentNodeInfo } from "../lib/contentNodes";
import { useIncrementalData } from "@funky/sdk/react";
import { getPageByUri } from "../lib/pages";
import {
  getStorefrontRouteRegistry,
  matchStorefrontRoute,
  routeRegistryCacheKey,
} from "../lib/storefrontPaths";
import { PageMockupPage } from "./PageMockupPage";
import { PostCategoryMockupPage } from "./PostCategoryMockupPage";
import { PostMockupPage } from "./PostMockupPage";
import { PostTagMockupPage } from "./PostTagMockupPage";
import { ProductCategoryMockupPage } from "./ProductCategoryMockupPage";
import { ProductMockupPage } from "./ProductMockupPage";
import { ProductTagMockupPage } from "./ProductTagMockupPage";
import { ProductBrandMockupPage } from "./ProductBrandMockupPage";
import { CommunityPostMockupPage } from "./CommunityPostMockupPage";
import { ContentLoadingState } from "../components/ContentLoadingState";
import { NotFoundContent } from "../components/NotFoundContent";
import { useCanonicalContentLanguage } from "../lib/useCanonicalContentLanguage";
import { resolveContentLanguageFallback } from "../lib/contentLanguageFallback";
import { resolveRouteLanguageSync } from "../lib/contentRouteLanguageSync";
import { STOREFRONT_BACKEND_PROFILE, STOREFRONT_DEFAULT_LANGUAGE } from "@funky/sdk";
import { shouldPreferCoreContentQueries } from "../lib/profileGraphqlCompatibility";
import { markRouteDataReady, markRouteRequestStart } from "../lib/contentReadinessInstrumentation";
import { artifactRouteHydrationEnabled } from "../lib/storefrontDocumentWarmup";
import { artifactCommerceHint } from "../lib/artifactCommerceHint";
import { getWarmedProduct, getWarmedProductArchive } from "../lib/artifactCommerceWarmup";
import { productRouteIdentifier } from "../lib/productRoutes";
import { resolveTaxonomyArchiveIdentifier } from "../lib/taxonomyRoutes";

export function ContentNodeRoute() {
  const t = useT();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const {
    configuredLanguageCodes,
    languageCode,
    languageBackendCode,
    languageSelectionRevision,
    setLanguageCodeFromRoute,
  } = useLanguage();
  const handledSelectionRevision = useRef(0);
  const pendingSelectionPath = useRef<string | null>(null);
  const warmupAttempted = useRef(false);
  const uri = pathname.endsWith("/") ? pathname : `${pathname}/`;
  useEffect(() => {
    if (warmupAttempted.current || pathname !== window.location.pathname) return;
    const root = document.getElementById("root");
    const visibleKind = root?.querySelector("main.storefront-artifact--product")
      ? "product"
      : root?.querySelector("main.storefront-artifact--archive") ? "archive" : null;
    if (!visibleKind) return;
    const serialized = document.getElementById("storefront-route-payload")?.textContent;
    const shell = document.querySelector<HTMLMetaElement>('meta[name="storefront-artifact-shell"]')?.content;
    if (!serialized || !shell) return;
    let payload: unknown;
    try {
      payload = JSON.parse(serialized);
    } catch (error) {
      console.warn("Artifact commerce warmup payload could not be parsed.", error);
      return;
    }
    const hint = artifactCommerceHint(payload, pathname, shell, languageCode, visibleKind);
    if (!hint) return;
    warmupAttempted.current = true;
    performance.mark("storefront:artifact-commerce-warmup");
    const request = hint.kind === "product"
      ? (() => {
          const identifier = productRouteIdentifier(pathname);
          return getWarmedProduct(identifier, languageCode);
        })()
      : (() => {
          const identifier = resolveTaxonomyArchiveIdentifier(pathname);
          return getWarmedProductArchive(
            hint.taxonomy,
            identifier.identifier,
            identifier.idType,
            languageCode,
            languageBackendCode,
            configuredLanguageCodes,
          );
        })();
    void request.catch((error: unknown) => {
      console.warn("Artifact commerce warmup failed; normal route loading remains available.", error);
    });
  }, [pathname, languageCode, languageBackendCode, configuredLanguageCodes]);
  const pageLookupCacheKey = `content-page-by-uri:v1:${uri}`;
  const useRouteRegistry = !shouldPreferCoreContentQueries(STOREFRONT_BACKEND_PROFILE);
  const { data: routeRegistry, isLoading: isLoadingRouteRegistry } = useIncrementalData(
    routeRegistryCacheKey(configuredLanguageCodes[0] || STOREFRONT_DEFAULT_LANGUAGE, configuredLanguageCodes),
    () => getStorefrontRouteRegistry(configuredLanguageCodes[0], configuredLanguageCodes),
    useRouteRegistry,
  );
  const matchedRoute = useRouteRegistry
    ? matchStorefrontRoute(routeRegistry || [], pathname)
    : null;
  const shouldLookupGenericContent = !useRouteRegistry
    || (!isLoadingRouteRegistry && !matchedRoute);
  const {
    data: page,
    isLoading: isLoadingPage,
    isRevalidating: isRevalidatingPage,
    error: pageError,
  } = useIncrementalData(
    pageLookupCacheKey,
    () => getPageByUri(uri),
    shouldLookupGenericContent,
  );
  useCanonicalContentLanguage(
    page?.languageCode,
    page?.translations || [],
    pathname,
    !isLoadingPage && !isRevalidatingPage,
    !isLoadingRouteRegistry && !matchedRoute,
    page?.uri,
  );
  const languageSelectionChanged = handledSelectionRevision.current !== languageSelectionRevision;
  const languageSelectionPending = languageSelectionChanged || pendingSelectionPath.current === pathname;
  const { data: nodeInfo, isLoading, error } = useIncrementalData(
    `content-node:v3:${uri}`,
    () => getContentNodeInfo(uri, undefined, undefined, { probePage: false }),
    shouldLookupGenericContent,
  );
  const shouldResolveLanguageFallback = !isLoadingRouteRegistry
    && !isLoadingPage
    && !isLoading
    && !pageError
    && !error
    && !matchedRoute
    && !page
    && !nodeInfo;
  const {
    data: languageFallbackPath,
    isLoading: isLoadingLanguageFallback,
    error: languageFallbackError,
  } = useIncrementalData(
    `content-language-fallback:v1:${uri}:${languageCode}:${configuredLanguageCodes.join(",")}:${shouldResolveLanguageFallback ? "resolve" : "skip"}`,
    () => shouldResolveLanguageFallback
      ? resolveContentLanguageFallback(pathname, languageCode, configuredLanguageCodes, {
          getPage: getPageByUri,
          getNodeInfo: (candidate) => getContentNodeInfo(candidate, undefined, undefined, { probePage: false }),
        })
      : Promise.resolve(null),
  );

  useEffect(() => {
    if (!matchedRoute) return;
    const decision = resolveRouteLanguageSync(
      pendingSelectionPath.current,
      pathname,
      languageSelectionChanged,
    );
    if (languageSelectionChanged) {
      handledSelectionRevision.current = languageSelectionRevision;
    }
    pendingSelectionPath.current = decision.pendingSelectionPath;
    if (!decision.shouldSynchronizeRouteLanguage) return;
    if (matchedRoute.languageCode !== languageCode) {
      setLanguageCodeFromRoute(matchedRoute.languageCode);
    }
  }, [
    languageCode,
    languageSelectionChanged,
    languageSelectionRevision,
    matchedRoute,
    pathname,
    setLanguageCodeFromRoute,
  ]);

  useEffect(() => {
    if (!shouldResolveLanguageFallback || !languageFallbackPath) return;
    navigate(languageFallbackPath, { replace: true });
  }, [languageFallbackPath, navigate, shouldResolveLanguageFallback]);

  // Instrumentation: measure how long each routed content lookup takes, independent
  // of navigation-shell readiness. `isRouteContentReady` mirrors the negation of every
  // loading/fallback gate below — once true, the render below returns real content or
  // a definitive not-found state rather than another loading placeholder.
  const artifactPageTypePending = artifactRouteHydrationEnabled && Boolean(page) && isLoading;
  const isRouteContentReady = Boolean(matchedRoute) || (
    (!isLoadingRouteRegistry || (artifactRouteHydrationEnabled && Boolean(nodeInfo || (page && !isLoading))))
    && !(isLoading && (!page || artifactRouteHydrationEnabled))
    && !(isLoadingPage && !nodeInfo)
    && !(shouldResolveLanguageFallback && (isLoadingLanguageFallback || languageFallbackPath))
  );
  useEffect(() => {
    markRouteRequestStart();
  }, [uri]);
  useEffect(() => {
    if (isRouteContentReady) markRouteDataReady();
  }, [isRouteContentReady, uri]);

  if (artifactRouteHydrationEnabled && page && !isLoading && (!nodeInfo || nodeInfo.type === "Page")) {
    return (
      <PageMockupPage
        routeKey={matchedRoute?.key}
        loadPage={() => getPageByUri(uri)}
        pageCacheKey={pageLookupCacheKey}
        synchronizeLanguage={false}
      />
    );
  }

  // CMS route pages resolved from the ordinary Page registry take highest priority.
  if (matchedRoute) {
    if (!languageSelectionPending && matchedRoute.languageCode !== languageCode) {
      return <ContentLoadingState label="Selecting route language" />;
    }

    return <PageMockupPage routeKey={matchedRoute.key} synchronizeLanguage={false} />;
  }

  // Render whichever authoritative lookup resolves first. The remaining lookup
  // may still refine the route type without holding a known page or post off-screen.
  const routeRegistryBlocksKnownContent = isLoadingRouteRegistry
    && (!artifactRouteHydrationEnabled || (!page && !nodeInfo));
  if (routeRegistryBlocksKnownContent || artifactPageTypePending || (isLoading && !page) || (isLoadingPage && !nodeInfo)) {
    return <ContentLoadingState label="Resolving content" />;
  }
  const fatalPageError = nodeInfo ? null : pageError;
  if (error || fatalPageError || languageFallbackError) {
    const routeError = error || fatalPageError || languageFallbackError;
    return (
      <section role="alert" className="mx-auto grid max-w-lg gap-4 py-16 text-center">
        <h1 className="m-0 text-2xl font-bold">{t("error.page_unavailable")}</h1>
        <p className="m-0 text-zinc-500">{routeError?.message}</p>
      </section>
    );
  }
  if (shouldResolveLanguageFallback && (isLoadingLanguageFallback || languageFallbackPath)) {
    return <ContentLoadingState label="Finding available translation" />;
  }

  // nodeInfo.__typename is the authoritative type. Only fall back to the page
  // check when nodeInfo explicitly confirms this is a Page (or is absent but
  // page loaded — e.g. for very old backends that lack the typeQuery field).
  if (nodeInfo?.type === "CommunityPost") {
    return <CommunityPostMockupPage />;
  }
  if (nodeInfo?.type === "Post") {
    return <PostMockupPage />;
  }
  if (nodeInfo?.type === "Product") {
    return <ProductMockupPage />;
  }
  if (nodeInfo?.type === "ProductCategory") {
    return <ProductCategoryMockupPage />;
  }
  if (nodeInfo?.type === "ProductTag") {
    return <ProductTagMockupPage />;
  }
  if (nodeInfo?.type === "ProductBrand") {
    return <ProductBrandMockupPage />;
  }
  if (nodeInfo?.type === "Category") {
    return <PostCategoryMockupPage />;
  }
  if (nodeInfo?.type === "Tag") {
    return <PostTagMockupPage />;
  }
  if (nodeInfo?.type === "Page" || page) {
    return <PageMockupPage synchronizeLanguage={false} />;
  }
  return <NotFoundContent />;
}
