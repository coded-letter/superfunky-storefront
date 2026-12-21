import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { contentDescription, Seo, useLanguage, useLayoutPreferences, useT } from "@funky/ui";
import { Breadcrumbs, seoBreadcrumbsToItems } from "./Breadcrumbs";
import { useIncrementalData } from "@funky/sdk/react";
import { mountCmsBehaviors, sanitizeCmsHtml } from "../lib/cmsBehaviors";
import { mountEnqueuedScripts } from "../lib/pageScripts";
import { afterMountedPageStylesSettle, mountPageStyles } from "../lib/pageStyles";
import { BACKEND_ORIGIN } from "@funky/sdk";
import { getPageByUri, type CmsPage } from "../lib/pages";
import { useCanonicalContentLanguage } from "../lib/useCanonicalContentLanguage";
import {
  WORDPRESS_SHORTCODE_RENDERERS,
  type WordPressShortcodeRenderer,
} from "./wordpressShortcodes";
import { ContentLoadingState } from "./ContentLoadingState";
import { getInitialCmsPageMarkup } from "../lib/prerenderSnapshot";
import { activatePrerenderImages } from "../lib/prerenderImages";
import { resolveConfiguredContentLanguage } from "../lib/contentLanguageFallback";
import {
  normalizeShortcodeName,
  normalizeRenderedShortcodeOutput,
  recoverRawShortcodeAttributes,
  normalizeSupportedShortcodes,
  slotRenderableShortcodeMarkers,
  type SlottedShortcodeMarker,
} from "../lib/shortcodeMarkup";
import { ProtectedPageError, unlockProtectedPage } from "../lib/protectedPages";
import { parseStorefrontAuthRef, withStorefrontAuthRef } from "../lib/authRef";
import { useStorefrontPath } from "../lib/storefrontPaths";
import { useNavigationData } from "../state/navigationData";
import { merchantOrganization } from "../lib/merchantPolicy.mjs";
import { readStaticMerchantOrganization } from "../lib/staticMerchantOrganization.mjs";

type CmsPageContentProps = {
  className?: string;
  fallback?: ReactNode;
  notFoundFallback?: ReactNode;
  showFallbackWhileLoading?: boolean;
  emptyFallback?: ReactNode;
  loadPage?: () => Promise<CmsPage | null>;
  pageCacheKey?: string;
  rootId?: string;
  fallbackRobots?: string;
  robots?: string;
  shortcodeRenderers?: Record<string, WordPressShortcodeRenderer>;
  synchronizeLanguage?: boolean;
};

function ProtectedPageGate({
  error,
  pageUri,
  onUnlocked,
}: {
  error: ProtectedPageError;
  pageUri: string;
  onUnlocked: () => void;
}) {
  const { pathname, search, hash } = useLocation();
  const loginPath = useStorefrontPath("auth-login", "/auth");
  const [password, setPassword] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const safeRef = parseStorefrontAuthRef(`${pathname}${search}${hash}`);

  if (error.kind === "auth-required") {
    return (
      <section aria-labelledby="private-page-title" className="mx-auto grid max-w-xl gap-4 rounded-3xl border border-zinc-200 p-8 dark:border-zinc-700">
        <h1 id="private-page-title" className="m-0 text-2xl font-bold">Private page</h1>
        <p className="m-0">Sign in with an administrator or editor account that can read private pages.</p>
        <Link className="w-fit rounded-full bg-brand-600 px-5 py-3 font-semibold text-white no-underline" to={withStorefrontAuthRef(loginPath, safeRef)}>
          Sign in to continue
        </Link>
      </section>
    );
  }

  return (
    <section aria-labelledby="protected-page-title" className="mx-auto grid max-w-xl gap-4 rounded-3xl border border-zinc-200 p-8 dark:border-zinc-700">
      <h1 id="protected-page-title" className="m-0 text-2xl font-bold">Password-protected page</h1>
      <p className="m-0">Enter the WordPress page password to continue.</p>
      <form
        className="grid gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          setSubmitting(true);
          setSubmitError("");
          try {
            await unlockProtectedPage(pageUri, password);
            onUnlocked();
          } catch (unlockError) {
            setSubmitError(unlockError instanceof Error ? unlockError.message : "The page could not be unlocked.");
          } finally {
            setSubmitting(false);
          }
        }}
      >
        <label htmlFor="protected-page-password" className="font-semibold">Page password</label>
        <input
          id="protected-page-password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-describedby={submitError ? "protected-page-error" : undefined}
          className="rounded-xl border border-zinc-300 bg-white px-4 py-3 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        {submitError ? <p id="protected-page-error" role="alert" className="m-0 text-sm text-red-700 dark:text-red-300">{submitError}</p> : null}
        <button type="submit" disabled={submitting} className="w-fit rounded-full bg-brand-600 px-5 py-3 font-semibold text-white disabled:opacity-60">
          {submitting ? "Checking password…" : "Unlock page"}
        </button>
      </form>
    </section>
  );
}

export function CmsPageContent({
  className = "",
  fallback,
  notFoundFallback,
  showFallbackWhileLoading = false,
  emptyFallback,
  loadPage,
  pageCacheKey,
  rootId,
  fallbackRobots,
  robots,
  shortcodeRenderers = {},
  synchronizeLanguage = true,
}: CmsPageContentProps) {
  const t = useT();
  const { showCodeControls } = useLayoutPreferences();
  const { pathname } = useLocation();
  const { languageCode, configuredLanguageCodes } = useLanguage();
  const { data: navigationData, hasResolvedData } = useNavigationData();
  const [initialOrganization] = useState(() =>
    typeof document !== "undefined" && isHomePath(pathname, configuredLanguageCodes)
      ? readStaticMerchantOrganization(document.head)
      : undefined);
  const pageUri = normalizePageUri(pathname);
  const contentRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<HTMLElement>(null);
  const [pageStylesReady, setPageStylesReady] = useState(false);
  const [protectedPageRevision, setProtectedPageRevision] = useState(0);
  const resolvedPageCacheKey = pageCacheKey
    || (protectedPageRevision > 0
      ? `page:${pageUri}:protected-${protectedPageRevision}`
      : `page:${pageUri}`);
  const { data: page, isLoading, isRevalidating, error } = useIncrementalData(
    resolvedPageCacheKey,
    loadPage || (() => getPageByUri(pageUri)),
  );
  const contentLanguageCode = resolveConfiguredContentLanguage(
    page?.languageCode,
    languageCode,
    configuredLanguageCodes,
  );
  useCanonicalContentLanguage(
    synchronizeLanguage ? contentLanguageCode : undefined,
    synchronizeLanguage ? page?.translations || [] : [],
    pathname,
    !isLoading && !isRevalidating,
    synchronizeLanguage,
    page?.uri,
  );
  const homePath = isHomePath(pathname, configuredLanguageCodes);
  const initialMarkup = homePath ? getInitialCmsPageMarkup() : "";

  useEffect(() => {
    if (contentRef.current && page?.headlessContent) {
      return mountCmsBehaviors(contentRef.current, showCodeControls);
    }
    return undefined;
  }, [page?.headlessContent, showCodeControls]);

  useLayoutEffect(() => {
    if ((!isLoading && !error) || !snapshotRef.current) return undefined;
    return activatePrerenderImages(snapshotRef.current);
  }, [error, isLoading]);

  useLayoutEffect(() => {
    setPageStylesReady(false);
    if (!page) return undefined;
    const unmountStyles = mountPageStyles(page.themeStyles, BACKEND_ORIGIN);
    const stopWaitingForStyles = afterMountedPageStylesSettle(() => setPageStylesReady(true));
    return () => {
      stopWaitingForStyles();
      unmountStyles();
    };
  }, [page?.themeStyles]);

  useEffect(() => {
    if (!page) return undefined;
    return mountEnqueuedScripts(page.scripts);
  }, [page?.scripts]);

  const resolvedShortcodeRenderers = { ...WORDPRESS_SHORTCODE_RENDERERS, ...shortcodeRenderers };

  if ((isLoading || error) && initialMarkup) {
    return (
      <section
        ref={snapshotRef}
        aria-label="Storefront content"
        data-cms-page
        data-prerendered-cms-snapshot
        className={`sf-cms-page funky-cms-page-content ${className}`}
      >
        <div
          className="wp-site-blocks entry-content is-layout-flow"
          dangerouslySetInnerHTML={{ __html: sanitizeCmsHtml(initialMarkup) }}
        />
      </section>
    );
  }

  if (isLoading) {
    if (showFallbackWhileLoading && fallback !== undefined) return fallback;
    return <ContentLoadingState label={t("loading.page")} />;
  }

  if (error) {
    if (error instanceof ProtectedPageError) {
      return (
        <ProtectedPageGate
          error={error}
          pageUri={pageUri}
          onUnlocked={() => setProtectedPageRevision((revision) => revision + 1)}
        />
      );
    }
    if (fallback !== undefined) return fallback;
    return <PageStatus title={t("error.page_unavailable")} message={error.message} />;
  }

  if (!page) {
    if (notFoundFallback !== undefined) return notFoundFallback;
    if (fallback !== undefined) return fallback;
    return <PageStatus title="Page not found" message="This page is unavailable." />;
  }

  const description = page.seo.description || page.seo.opengraphDescription || contentDescription(page.headlessContent || page.content);
  const breadcrumbs = homePath
    ? []
    : seoBreadcrumbsToItems(page.seo.breadcrumbs, [{ label: "Home", href: "/" }, { label: page.title }]);
  const renderedContent = renderCmsContent(
    page.headlessContent || page.content,
    resolvedShortcodeRenderers,
    page.headlessShortcodes,
  );
  const hasRenderedContent = Boolean(page.headlessContent || page.content || renderedContent);
  return (
    <>
      <Seo
        title={page.seo.title || page.title}
        description={description || undefined}
        canonical={homePath
          ? `${window.location.origin}${pathname === "/" ? "" : pathname.replace(/\/+$/, "")}`
          : page.seo.canonical || page.seo.opengraphUrl || `${window.location.origin}${pathname}`}
        languageCode={contentLanguageCode}
        keywords={page.seo.keywords || undefined}
        siteName={page.seo.siteName || navigationData?.storefrontConfig.branding.storeName || undefined}
        organizationJsonLd={homePath
          ? hasResolvedData
            ? merchantOrganization(navigationData?.storefrontConfig.merchantPolicy, page.seo.siteName || navigationData?.storefrontConfig.branding.storeName, window.location.origin)
            : initialOrganization
          : undefined}
        appendSiteName={false}
        robots={
          robots
          || (
            homePath
              ? "index, follow"
              : page.seo.robotsSource === "explicit"
                ? page.seo.robots
                : fallbackRobots || page.seo.robots
          )
        }
        opengraphType={page.seo.opengraphType === "article" ? "article" : "website"}
        opengraphTitle={page.seo.opengraphTitle || undefined}
        opengraphDescription={page.seo.opengraphDescription || undefined}
        image={page.featuredImage
          ? {
            url: page.featuredImage.sourceUrl,
            alt: page.featuredImage.altText || page.title,
            width: page.featuredImage.width,
            height: page.featuredImage.height,
          }
          : page.seo.opengraphImage
            ? { url: page.seo.opengraphImage, alt: page.title }
            : undefined}
        opengraphPublishedTime={page.seo.opengraphPublishedTime || undefined}
        opengraphModifiedTime={page.seo.opengraphModifiedTime || undefined}
        opengraphAuthor={page.seo.opengraphAuthor || undefined}
        opengraphPublisher={page.seo.opengraphPublisher || undefined}
        twitterTitle={page.seo.twitterTitle || undefined}
        twitterDescription={page.seo.twitterDescription || undefined}
        schema={{
          pageType: page.seo.pageType || undefined,
          articleType: page.seo.articleType || undefined,
        }}
        breadcrumbs={page.seo.breadcrumbs}
        translations={page.translations.map((translation) => ({
          languageCode: translation.languageCode,
          url: translation.uri,
        }))}
      />

      {breadcrumbs.length > 1 ? <Breadcrumbs items={breadcrumbs} includeStructuredData={page.seo.breadcrumbs.length < 2} /> : null}

      {hasRenderedContent ? (
        <section
          id={rootId}
          aria-label={`${page.title} content`}
          data-cms-page={page.databaseId}
          data-cms-styles-ready={pageStylesReady ? "true" : undefined}
          data-cms-shortcodes={JSON.stringify(page.headlessShortcodes)}
          className={`sf-cms-page funky-cms-page-content ${className}`}
        >
          <div
            ref={contentRef}
            className="wp-site-blocks entry-content is-layout-flow grid gap-4 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300"
          >
            {renderedContent}
          </div>
        </section>
      ) : emptyFallback || null}
    </>
  );
}

export function renderCmsContent(
  html: string,
  renderers: Record<string, WordPressShortcodeRenderer>,
  rawShortcodes: readonly string[] = [],
): ReactNode {
  html = normalizeRenderedShortcodeOutput(sanitizeCmsHtml(html), Object.keys(renderers), rawShortcodes);
  html = normalizeSupportedShortcodes(html, Object.keys(renderers));
  const slotted = slotRenderableShortcodeMarkers(html, rawShortcodes);
  const markers = slotted.markers;
  const slots = markers.map((marker) => {
    const name = marker.name;
    const renderer = resolveRenderer(renderers, name);
    if (renderer) {
      return {
        marker,
        content: (
          <div
            className={`sf-shortcode sf-shortcode-${normalizeShortcodeName(name).replaceAll("_", "-")}`}
            data-rendered-cms-shortcode={name}
          >
            {renderer(marker.attributes)}
          </div>
        ),
      };
    }
    return {
      marker,
      content: (
        <p role="alert" className="m-0 rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          Site shortcode [{name}] has no storefront renderer.
        </p>
      ),
    };
  });

  if (!slotted.html) return null;

  return (
    <>
      {slotted.html ? <NestedWordPressShortcodes key={slotted.html} html={slotted.html} slots={slots} /> : null}
    </>
  );
}

type NestedShortcodeSlot = {
  marker: SlottedShortcodeMarker;
  content: ReactNode;
};

function NestedWordPressShortcodes({ html, slots }: { html: string; slots: NestedShortcodeSlot[] }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [targets, setTargets] = useState<(Element | null)[]>([]);

  useLayoutEffect(() => {
    setTargets(slots.map(({ marker }) =>
      contentRef.current?.querySelector(`[data-funkycommerce-render-slot="${marker.slotId}"]`) || null,
    ));
  }, [html, slots]);

  return (
    <>

      <div ref={contentRef} className="wp-content-fragment asas" dangerouslySetInnerHTML={{ __html: html }} />
      {slots.map(({ marker, content }, index) => (
        <DeferredShortcodePortal
          key={marker.slotId}
          target={targets[index]}
          marker={marker}
          content={content}
        />
      ))}
    </>
  );
}

function DeferredShortcodePortal({
  target,
  marker,
  content,
}: {
  target: Element | null | undefined;
  marker: SlottedShortcodeMarker;
  content: ReactNode;
}) {
  const { pathname } = useLocation();
  const isCommunityRoute = /^\/(?:[a-z]{2}\/)?(?:community|spolecznosc)(?:\/|$)/i.test(pathname);
  const eager = (isCommunityRoute && marker.name.startsWith("community-")) || marker.name.includes("hero");
  const [observed, setObserved] = useState(false);
  const active = eager || observed;

  useLayoutEffect(() => {
    if (!target || active) return undefined;
    const bounds = target.getBoundingClientRect();
    const leadDistance = 400;
    if (bounds.top <= window.innerHeight + leadDistance && bounds.bottom >= -leadDistance) {
      setObserved(true);
      return undefined;
    }
    if (!("IntersectionObserver" in window)) {
      setObserved(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setObserved(true);
        observer.disconnect();
      },
      { rootMargin: `${leadDistance}px 0px` },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [active, target]);

  if (!target) return null;
  return createPortal(
    active
      ? content
      : (
        <div
          role="status"
          aria-label={`Loading ${marker.name} section`}
          data-deferred-cms-shortcode={marker.name}
          className="flex min-h-24 items-center justify-center"
        >
          <div className="relative inline-flex items-center justify-center">
            <div className="absolute h-6 w-6 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-900 dark:border-zinc-600 dark:border-t-zinc-100" />
            <span className="sr-only">Loading {marker.name}</span>
          </div>
        </div>
      ),
    target,
    marker.slotId,
  );
}

function resolveRenderer(
  renderers: Record<string, WordPressShortcodeRenderer>,
  name: string,
): WordPressShortcodeRenderer | undefined {
  const normalizedName = normalizeShortcodeName(name);
  return renderers[name] || renderers[normalizedName];
}


function normalizePageUri(pathname: string): string {
  const withLeadingSlash = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;
}

function isHomePath(pathname: string, configuredLanguageCodes: readonly string[]): boolean {
  if (pathname === "/") return true;
  const normalizedPath = pathname.replace(/^\/|\/$/g, "").toLowerCase();
  return configuredLanguageCodes.length >= 2 && configuredLanguageCodes.includes(normalizedPath);
}

function PageStatus({ title, message }: { title: string; message: string }) {
  return (
    <section className="mx-auto mt-16 grid max-w-lg gap-4 rounded-3xl border border-zinc-200/80 bg-white p-10 text-center shadow-soft dark:border-zinc-800 dark:bg-zinc-900">
      <h1 className="m-0 font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">{title}</h1>
      <p className="m-0 text-zinc-500 dark:text-zinc-400">{message}</p>
    </section>
  );
}
