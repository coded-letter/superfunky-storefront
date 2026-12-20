import { useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { normalizeLanguagePath, PaginableProductGrid, Seo, useCurrency, useLanguage, useLayoutPreferences, useT } from "@funky/ui";
import { Breadcrumbs, seoBreadcrumbsToItems } from "../components/Breadcrumbs";
import { ContentLoadingState } from "../components/ContentLoadingState";
import { ArtifactCommercePreview } from "../components/ArtifactCommercePreview";
import { NotFoundContent } from "../components/NotFoundContent";
import { HeroMock } from "../components/HeroMock";
import { useIncrementalData } from "@funky/sdk/react";
import { useStorefrontPath } from "../lib/storefrontPaths";
import {
  refreshSimpleArchiveSnapshot,
  type CmsProductArchive,
  type CommerceTaxonomy,
} from "../lib/commerce";
import { getWarmedProductArchive } from "../lib/artifactCommerceWarmup";
import { readInitialArtifactCommercePreview } from "../lib/artifactCommercePreview";
import {
  resolveTaxonomyArchiveIdentifier,
} from "../lib/taxonomyRoutes";
import { ArchiveDescriptionSection } from "./shared";
import { useCanonicalContentLanguage } from "../lib/useCanonicalContentLanguage";
import { archivePricesChanged, useCommerceReadinessTiming, useConfirmedPriceChange } from "../lib/commercePriceChanges";

export function ProductTaxonomyArchivePage({ taxonomy }: { taxonomy: CommerceTaxonomy }) {
  const t = useT();
  const { pathname, search } = useLocation();
  const { slug } = useParams();
  const { languageCode, languageBackendCode, configuredLanguageCodes } = useLanguage();
  const [initialPreview] = useState(() => ({
    pathname,
    search,
    languageCode,
    taxonomy,
    preview: readInitialArtifactCommercePreview(pathname, languageCode, { kind: "taxonomy", taxonomy }),
  }));
  const artifactPreview = initialPreview.pathname === pathname
    && initialPreview.search === search
    && initialPreview.languageCode === languageCode
    && initialPreview.taxonomy === taxonomy
    ? initialPreview.preview
    : null;
  const lastResolvedArchive = useRef<CmsProductArchive | null>(null);
  const currentIdentifier = resolveTaxonomyArchiveIdentifier(pathname, slug);
  const { data: archive, isLoading, isRevalidating, error } = useIncrementalData(
    `product-${taxonomy}:v3:${currentIdentifier.idType}:${currentIdentifier.identifier}:${languageCode}`,
    () => getWarmedProductArchive(
      taxonomy,
      currentIdentifier.identifier,
      currentIdentifier.idType,
      languageCode,
      languageBackendCode,
      configuredLanguageCodes,
    ),
    true,
    {
      refreshSeedImmediately: true,
      refreshCached: (cached) => cached ? refreshSimpleArchiveSnapshot(cached, undefined, {
        taxonomy, ...currentIdentifier, languageCode,
      }) : Promise.resolve(null),
    },
  );
  if (archive) lastResolvedArchive.current = archive;
  const priceChanged = useConfirmedPriceChange(
    `product-${taxonomy}:${currentIdentifier.idType}:${currentIdentifier.identifier}:${languageCode}`,
    archive, !isRevalidating && !error, archivePricesChanged,
  );
  useCommerceReadinessTiming(
    `product-${taxonomy}:${currentIdentifier.idType}:${currentIdentifier.identifier}:${languageCode}`,
    Boolean(archive) && !isLoading && !isRevalidating && !error,
  );

  useCanonicalContentLanguage(
    archive?.languageCode || lastResolvedArchive.current?.languageCode,
    archive?.translations || lastResolvedArchive.current?.translations || [],
    pathname,
    !isLoading && !isRevalidating,
    true,
    archive?.uri || lastResolvedArchive.current?.uri,
  );

  if (!archive && (isLoading || error) && artifactPreview) {
    return <ArtifactCommercePreview preview={artifactPreview} error={error} loadingLabel={t("loading.product_archive")} />;
  }
  if (isLoading) return <ContentLoadingState label={t("loading.product_archive")} />;
  if (error && !archive) return <ArchiveStatus title={t("error.archive_unavailable")} message={t("archive.collection_unavailable")} />;
  if (!archive) {
    return <NotFoundContent />;
  }

  return <ProductTaxonomyArchive archive={archive} liveReady={!isRevalidating && !error} refreshError={error} priceChanged={priceChanged} />;
}

function ProductTaxonomyArchive({ archive, liveReady, refreshError, priceChanged }: {
  archive: CmsProductArchive;
  liveReady: boolean;
  refreshError: Error | null;
  priceChanged: boolean;
}) {
  const t = useT();
  const { formatBaseAmount } = useCurrency();
  const { configuredLanguageCodes, languageCode } = useLanguage();
  const {
    productArchiveHeroLayout: heroVariant,
    shopProductCardVariant,
    showArchiveDescriptionInHero,
    showProductArchiveSubcategories,
  } = useLayoutPreferences();
  const isFullBleed = heroVariant === "fullbleed";
  const shopPath = useStorefrontPath("shop", "/shop");
  const taxonomyLabel = t(`archive.taxonomy.${archive.taxonomy}`);
  const brandDirectoryPath = normalizeLanguagePath("/product-brand", languageCode, configuredLanguageCodes);
  const localizedArchiveUri = normalizeLanguagePath(archive.uri, languageCode, configuredLanguageCodes);
  const title = archive.taxonomy === "tag" ? `#${archive.name}` : archive.name;
  const description = stripHtml(archive.descriptionHtml) ||
    t("archive.product_description", { name: archive.name, taxonomy: taxonomyLabel.toLowerCase() });
  const breadcrumbs = seoBreadcrumbsToItems(
    archive.seo.breadcrumbs,
    [
      { label: t("nav.home"), href: "/" },
      { label: t("nav.shop"), href: shopPath },
      ...(archive.taxonomy === "brand" ? [{ label: t("archive.product_brands_title"), href: brandDirectoryPath }] : []),
      { label: title },
    ],
  );

  return (
    <div className={`grid gap-8 ${isFullBleed ? "relative" : ""}`}>
      <Seo
        title={archive.seo.title || title}
        description={archive.seo.description || archive.seo.opengraphDescription || description}
        canonical={archive.seo.canonical || archive.seo.opengraphUrl || localizedArchiveUri}
        languageCode={languageCode}
        keywords={archive.seo.keywords || undefined}
        siteName={archive.seo.siteName || undefined}
        appendSiteName={false}
        robots="index, follow"
        opengraphType="website"
        opengraphTitle={archive.seo.opengraphTitle || title}
        opengraphDescription={archive.seo.opengraphDescription || description}
        image={archive.imageUrl
          ? { url: archive.imageUrl, alt: archive.name }
          : archive.seo.opengraphImage
            ? { url: archive.seo.opengraphImage, alt: archive.name }
            : undefined}
        twitterTitle={archive.seo.twitterTitle || undefined}
        twitterDescription={archive.seo.twitterDescription || undefined}
        schema={{ pageType: "CollectionPage" }}
        breadcrumbs={archive.seo.breadcrumbs}
      />
      <div className={isFullBleed ? "absolute left-0 top-4 z-20 text-white [&_a]:text-white/80 [&_span]:text-white/70" : ""}>
        <Breadcrumbs items={breadcrumbs} includeStructuredData={false} />
      </div>

      <div className="grid gap-3">
        <HeroMock
          variant={heroVariant}
          headingLevel="h1"
          kicker={taxonomyLabel}
          title={title}
          description={showArchiveDescriptionInHero ? description : undefined}
          image={archive.imageUrl || undefined}
          fullWidth={isFullBleed}
          secondaryCta={archive.taxonomy === "brand"
            ? { label: t("archive.all_brands"), href: brandDirectoryPath }
            : { label: t("archive.all_products"), href: shopPath }}
        />
      </div>

      {archive.siblings?.length ? (
        <nav aria-label={t("archive.product_taxonomy_aria", { taxonomy: taxonomyLabel })} className="flex flex-wrap gap-2">
          {archive.siblings.map((term) => (
            <Link
              key={term.id}
              to={normalizeLanguagePath(term.uri, languageCode, configuredLanguageCodes)}
              className={`rounded-full px-4 py-2 text-sm font-medium no-underline transition ${
                term.id === archive.id
                  ? "bg-brand-gradient text-white shadow-glow"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
              }`}
            >
              {archive.taxonomy === "tag" ? "#" : ""}{term.name}
            </Link>
          ))}
        </nav>
      ) : null}

      {archive.taxonomy === "category" && showProductArchiveSubcategories && archive.children?.length ? (
        <nav aria-label={`${title} subcategories`} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {archive.children.map((term) => (
            <Link
              key={term.id}
              to={normalizeLanguagePath(term.uri, languageCode, configuredLanguageCodes)}
              className="rounded-2xl border border-zinc-200 bg-white p-5 no-underline transition hover:border-brand-300 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900"
            >
              <span className="font-display text-lg font-bold text-zinc-950 dark:text-zinc-50">{term.name}</span>
              {term.count ? <span className="ml-2 text-sm text-zinc-500">({term.count})</span> : null}
            </Link>
          ))}
        </nav>
      ) : null}

      {priceChanged ? <p role="status" className="m-0 text-sm text-zinc-500 dark:text-zinc-400">{t("product.price_changed")}</p> : null}
      {!liveReady ? (
        <section className="grid gap-4">
          {refreshError ? (
            <p role="status" className="m-0 text-sm text-zinc-500 dark:text-zinc-400">
              {t("error.archive_unavailable")}: {refreshError.message}
            </p>
          ) : null}
          <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
            {archive.products.map((product) => (
              <li key={product.id}>
                <Link to={product.href || product.uri} className="grid gap-2 text-inherit no-underline">
                  {product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" className="aspect-square w-full rounded-2xl object-contain" /> : null}
                  <span className="font-semibold">{product.name}</span>
                  {product.priceRangeLabel || product.priceAmount !== undefined || product.priceLabel ? (
                    <span>{product.priceRangeLabel || (product.priceAmount !== undefined ? formatBaseAmount(product.priceAmount) : product.priceLabel)}</span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : archive.products.length ? (
        <PaginableProductGrid
          title={title}
          products={archive.products}
          cardVariant={shopProductCardVariant}
          gridVariant="standard"
        />
      ) : (
        <section className="grid gap-3 rounded-3xl border border-dashed border-zinc-300 bg-zinc-50 p-10 text-center dark:border-zinc-700 dark:bg-zinc-900/40">
          <h2 className="m-0 font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">{t("archive.no_products")}</h2>
          <p className="m-0 text-sm text-zinc-500 dark:text-zinc-400">
            {t(`archive.no_products_${archive.taxonomy}`)}
          </p>
        </section>
      )}

      {archive.descriptionHtml ? (
        <ArchiveDescriptionSection
          eyebrow={taxonomyLabel}
          title={title}
          image={archive.imageUrl || undefined}
          html={archive.descriptionHtml}
        />
      ) : null}
    </div>
  );
}

function ArchiveStatus({ title, message }: { title: string; message: string }) {
  const t = useT();
  const shopPath = useStorefrontPath("shop", "/shop");
  return (
    <section className="mx-auto grid max-w-2xl gap-4 py-20 text-center">
      <h1 className="m-0 font-display text-3xl font-bold text-zinc-950 dark:text-zinc-50">{title}</h1>
      <p className="m-0 text-zinc-600 dark:text-zinc-400">{message}</p>
      <Link to={shopPath} className="mx-auto rounded-full bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white no-underline">{t("archive.browse_shop")}</Link>
    </section>
  );
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
