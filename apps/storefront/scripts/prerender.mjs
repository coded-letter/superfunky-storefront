import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { splitInlineHydrationSeeds } from "../src/lib/inlineHydrationSeeds.mjs";
import { replaceSiteIconLinks, renderSiteIconLinks, selfHostSiteIcon, siteIconRedirects, stripSiteIconLinks } from "./site-icon.mjs";
import { brandFallbackShell } from "./shell-branding.mjs";
import { staticImageLoadingAttributes, staticImageLoadingOptions } from "./static-image-loading.mjs";
import { discoverStoreApiBrandRouteNodes, discoverStoreApiProductRouteNodes } from "./store-api-routes.mjs";
import { runWithConcurrency } from "./concurrency.mjs";
import {
createSeedFailureBudget,
isBackendTransportTimeout,
optionalSvgDimensions,
shouldRetryIsolatedRoutes,
shouldSkipOptionalRouteSeed,
} from "./prerender-resilience.mjs";
import {
  NOT_FOUND_ASSET_RULES,
  cmsNotFoundRouteRules,
  homepageAliasRules,
  renderFallbackNotFoundHtml,
  renderNotFoundSeoHead,
  selectCmsNotFoundRoute,
} from "./static-404.mjs";
import { brandPaletteCssVariables } from "../../../packages/ui/src/state/brandPalettes.mjs";
import {
  createWordPressElementTypographyCss,
  sanitizeWordPressFontFaces,
  sanitizeWordPressGlobalStyles,
  sanitizeWordPressStylesheetUrls,
  WORDPRESS_BLOCK_COMPATIBILITY_CSS,
} from "../src/lib/pageStyles.ts";
import { splitCustomCss } from "../src/lib/customCssLayers.mjs";
import { staticStyleSourceHash } from "../src/lib/staticStyleContract.mjs";
import { withStorefrontEditorPolicy } from "./security-policy.mjs";
import { normalizeStaticShortcodes } from "../src/lib/staticShortcodeMarkup.mjs";
import { addDefaultCmsIconDimensions } from "../src/lib/cmsIconSizing.mjs";
import { writeStaticWordPressStyleAssets } from "./static-wordpress-styles.mjs";
import { stripBootstrapOverlay } from "./static-html.mjs";
import { buildStaticRouteRegistryEntries, resolveStaticRouteRegistryPath } from "./static-route-registry.mjs";
import { routeRegistryCacheKey } from "../src/lib/storefrontRouteRegistry.ts";
import { sanitizeCmsHtml, sanitizeCmsStyleAttribute } from "../src/lib/cmsBehaviors.ts";
import { storefrontProxiedMediaUrl } from "../src/lib/storefrontMediaAssets.ts";
import { mediaDocumentProxyRule, rewriteStaticProxiedMediaUrls } from "./media-document-proxy.mjs";
import { mapMenuItems } from "../src/lib/menuMapping.ts";
import { canonicalLanguageRootPath } from "../../../packages/ui/src/locale/urlPaths.ts";
import {
  getMegaMenuConfiguration,
  isMenuInitiallyExpanded,
} from "../../../packages/ui/src/layout/menuClasses.ts";
import {
  canUseHomepageBlogSummary,
  canUseHomepageCommunityFeed,
  resolveBackendDataRequirements,
} from "../src/lib/backendDataRequirements.ts";
import {
  cmsRouteFromNode,
  normalizedRoutePath,
  normalizeLanguageRoutePath,
  prerenderRouteDirectoryPath,
} from "./route-paths.mjs";
import { sitemapUrl } from "./sitemap-url.mjs";
import { renderStaticSeedContent } from "./static-seed-content.mjs";
import { buildStaticStructuredData, staticBreadcrumbs } from "./static-structured-data.mjs";
import { merchantOrganization, parseMerchantPolicy } from "../src/lib/merchantPolicy.mjs";
import { backendPostUriFromStorefrontPath } from "../src/lib/postRoutePaths.mjs";
import { productRouteIdentifier } from "../src/lib/productRoutes.ts";
import { postTaxonomyArchiveCacheKey, resolvePostTaxonomyArchiveIdentifier, resolveTaxonomyArchiveIdentifier } from "../src/lib/taxonomyRoutes.ts";
import {
  hasOnlyMissingField,
  hasOnlyMissingRootField,
  hasOnlyUnknownTypes,
  hasOnlyOptionalRouteSchemaErrors,
} from "./optional-graphql.mjs";
import {
  buildConfiguredFrontPageQuery,
  buildCoreRoutesQuery,
  buildRoutesQuery,
} from "./route-query.mjs";
import {
  artifactConfigFromEnvironment,
  artifactProxyRedirects,
  createShellManifest,
  publishShellManifestForMode,
} from "./artifact-publish.mjs";
import { stableRouteIsAvailable } from "./route-availability.mjs";
import { navigationDataCacheKey } from "../src/lib/navigationCacheKey.mjs";
import { staticNavHrefMatchesRoute as matchesStaticNavigationRoute } from "./static-navigation-route.mjs";
import { composeNetlifyRedirects, validateNetlifyHeaders, validateNetlifyRedirects } from "./netlify-config.mjs";
import { injectBuildScripts, injectFallbackStyles } from "./build-scripts.mjs";

const staticNavigationRuntimeSource = await readFile(
  new URL("../src/lib/staticNavigationRuntime.js", import.meta.url),
  "utf8",
);
const outputDirectory = resolve("dist");
const template = await readFile(resolve(outputDirectory, "index.html"), "utf8");
const environmentSiteUrl = (process.env.VITE_SITE_URL || process.env.URL || process.env.DEPLOY_PRIME_URL)?.replace(/\/+$/, "");
const graphqlRequestOrigin = environmentSiteUrl ? new URL(environmentSiteUrl).origin : "";
const configuredSiteHostname = environmentSiteUrl ? new URL(environmentSiteUrl).hostname : "";
const configuredBackendHostname = process.env.VITE_GRAPHQL_ENDPOINT
  ? new URL(process.env.VITE_GRAPHQL_ENDPOINT).hostname
  : "";
const hasInteractiveStaticChrome = [configuredSiteHostname, configuredBackendHostname].some(
  (hostname) => hostname === "superfunky.pro" || hostname.endsWith(".superfunky.pro"),
);
const graphqlEndpoint = process.env.VITE_GRAPHQL_ENDPOINT?.trim()
  || "https://dev.superfunky.pro/graphql";
const backendBaseUrl = (() => {
  const endpoint = new URL(graphqlEndpoint);
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, "");
  return new URL(".", endpoint).toString();
})();
let defaultLanguage = process.env.VITE_DEFAULT_LANGUAGE?.trim().toLowerCase() || "en";
const configuredBackendProfile = process.env.VITE_BACKEND_PROFILE?.trim().toLowerCase() || "full";
const backendProfile = ["shell", "blog", "shop", "full"].includes(configuredBackendProfile)
  ? configuredBackendProfile
  : "full";
const commerceRoutesAvailable = backendProfile === "shop" || backendProfile === "full";
const COMMERCE_ROUTE_TYPES = [
  "ExternalProduct",
  "GroupProduct",
  "Product",
  "ProductBrand",
  "ProductCategory",
  "ProductTag",
  "SimpleProduct",
  "VariableProduct",
];
const expectedLanguages = (process.env.STOREFRONT_EXPECTED_LOCALES || "")
  .split(",")
  .map((locale) => locale.trim().toLowerCase())
  .filter((locale) => /^[a-z]{2}(?:-[a-z0-9]+)*$/.test(locale));
const artifactConfig = artifactConfigFromEnvironment();
let artifactDelivery = null;
const publicMediaProxyRoutes = new Map();
let backendLanguageFieldsAvailable = true;
let staticHydrationAssets = new Map();
let staticHydrationNavigationByLanguage = new Map();
let staticRouteRegistryAsset = null;
// Authoritative `{ key, uri, languageCode }` entries resolved from build-time
// CMS pages (see `buildStaticRouteRegistryEntries`). Populated once, right
// before per-route rendering starts, and consulted by the static header/mobile
// navigation to link account/wishlist/reading-list to their real configured
// page instead of guessing a slug — kept in lockstep with the React header,
// which resolves the exact same entries at runtime via `useStorefrontPath`.
let staticRouteRegistryEntries = [];
let staticPageHydrationAssets = new Map();
let staticContentHydrationAssets = new Map();
const STATIC_HYDRATION_TTL_MS = artifactConfig.delivery === "static-first"
  ? 24 * 60 * 60 * 1_000
  : 15 * 60 * 1_000;

const stableRoutes = [
  { path: "/", lang: "en", title: "FunkyCommerce", description: "A modern storefront experience for shopping, stories, and community.", indexable: true },
  { path: "/shop", lang: "en", title: "Shop | FunkyCommerce", description: "Browse the latest FunkyCommerce products and collections.", indexable: true },
  { path: "/product-brand", lang: "en", title: "Product brands | FunkyCommerce", description: "Browse every brand with products available in the FunkyCommerce catalog.", type: "ProductBrandDirectory", indexable: true },
  { path: "/blog", lang: "en", title: "Journal | FunkyCommerce", description: "Stories, guides, and inspiration from FunkyCommerce.", indexable: true },
  { path: "/author", lang: "en", title: "Authors | FunkyCommerce", description: "Meet the authors publishing stories on FunkyCommerce.", type: "AuthorDirectory", indexable: true },
  { path: "/sitemap", lang: "en", title: "Sitemap | FunkyCommerce", description: "Browse every public URL available in the latest generated site build.", indexable: true },
  { path: "/cart", lang: "en", title: "Cart | FunkyCommerce", description: "Review the products in your FunkyCommerce cart.", indexable: false },
  { path: "/checkout", lang: "en", title: "Checkout | FunkyCommerce", description: "Complete your FunkyCommerce order securely.", indexable: false },
  { path: "/account", lang: "en", title: "My account | FunkyCommerce", description: "Manage your FunkyCommerce account and orders.", indexable: false },
  { path: "/wishlist", lang: "en", title: "Wishlist | FunkyCommerce", description: "View your saved FunkyCommerce products.", indexable: false },
  { path: "/reading-list", lang: "en", title: "Reading list | FunkyCommerce", description: "Return to your saved FunkyCommerce stories.", indexable: false },
  { path: "/community", lang: "en", title: "Community | FunkyCommerce", description: "Discover creators and conversations in the FunkyCommerce community.", indexable: true },
  { path: "/community-author", lang: "en", title: "Community authors | FunkyCommerce", description: "Discover public creators and collaborators publishing community content.", type: "CommunityAuthorDirectory", indexable: true },
  { path: "/community-tag", lang: "en", title: "Community tags | FunkyCommerce", description: "Browse every tag used by published community posts.", type: "CommunityTagDirectory", indexable: true },
  { path: "/auth", lang: "en", title: "Sign in | FunkyCommerce", description: "Sign in to your FunkyCommerce account.", indexable: false },
  { path: "/order-success", lang: "en", title: "Order confirmed | FunkyCommerce", description: "Your FunkyCommerce order has been confirmed.", indexable: false },
  { path: "/order-success/digital", lang: "en", title: "Digital order downloads | FunkyCommerce", description: "Access the downloads for your completed digital order.", indexable: false },
  { path: "/unsubscribe", lang: "en", title: "Email preferences | FunkyCommerce", description: "Update your FunkyCommerce email preferences.", indexable: false },
];

const ROUTE_SEO_SUPPORT_QUERY = `
  query StorefrontRouteSeoSupport {
    posts(first: 1) {
      nodes {
        seo { title }
      }

    }
  }
`;

const PUBLIC_ROBOTS_SUPPORT_QUERY = `
  query StorefrontPublicRobotsSupport {
    pages(first: 1) {
      nodes {
        funkycommercePublicRobots { noindex nofollow }
      }
    }
  }
`;

const SPECIAL_PAGE_SUPPORT_QUERY = `
  query StorefrontSpecialPageSupport {
    pages(first: 1) {
      nodes {
        isPrivacyPage
        isTermsPage
      }
    }
  }
`;

const SHOP_PAGE_SUPPORT_QUERY = `
  query StorefrontShopPageSupport {
    pages(first: 1) {
      nodes {
        isShopPage
      }
    }
  }
`;

const LANGUAGES_QUERY = `
  query StorefrontLanguages {
    languages { code slug }
  }
`;

const STOREFRONT_CONFIG_LANGUAGES_QUERY = `
  query StorefrontConfigLanguages {
    storefrontConfig: funkycommerceStorefrontConfig {
      languages { code name }
    }
  }
`;

const STATIC_GENERATION_CONFIG_QUERY = `
  query StorefrontStaticGenerationConfig {
    funkycommerceStaticGenerationConfig
  }
`;

const STATIC_CHROME_QUERY = `
  query StorefrontStaticChrome($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      branding {
        storeName
        tagline
        logoUrl
      }
      layout {
        brandPalette
        brandGradientStyle
        themeMaxWidthPx
      }
    }
    themeStyles: funkycommerceThemeStyles {
      customCss
      fontFaceStyles
      globalStyles
      stylesheets
      colors { slug color }
    }
  }
`;

const STATIC_CHROME_DECORATION_QUERY = `
  query StorefrontStaticChromeDecoration($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      branding {
        iconUrl
        promoHtml
      }
      layout {
        showAnnouncementBar
        announcementBarScrollEffect
        showBreadcrumbs
      }
    }
    menus(first: 100) {
      nodes {
        name
        slug
        locations
        menuItems(first: 100) {
          nodes {
            id
            databaseId
            parentDatabaseId
            order
            label
            title
            description
            path
            uri
            url
            target
            cssClasses
            linkRelationship
            locations
          }
        }
      }
    }
  }
`;

const STATIC_HEADER_CONTROLS_QUERY = `
  query StorefrontStaticHeaderControls($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      baseCurrency
      currencies { code symbol }
      features {
        search
        languages
        currencies
        account
        push
        readingList
        wishlist
        cart
      }
      headerIcons {
        search
        theme
        account
        readingList
        wishlist
        cart
        menu
      }
      headerIconMedia {
        search
        theme
        account
        readingList
        wishlist
        cart
        menu
      }
      layout {
        headerSearchVariant
        mobileMenuWidth
        mobileMenuHeight
        showCodeControls
        showHeaderSearchIcon
        showHeaderLanguageSwitcher
        showHeaderCurrencySwitcher
        showHeaderDarkModeToggle
        showHeaderAccountLink
        showHeaderReadingListLink
        showHeaderWishlistLink
        showHeaderCartIcon
      }
    }
  }
`;

const STATIC_HEADER_ASSISTANT_QUERY = `
  query StorefrontStaticHeaderAssistant($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      aiAssistant {
        enabled
        placement
        showHeader
        showFixed
      }
      headerIcons { assistant }
      headerIconMedia { assistant }
    }
  }
`;

const STATIC_FOOTER_CREDIT_QUERY = `
  query StorefrontStaticFooterCredit($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      footer {
        themeCredit
        showThemeCredit
      }
    }
  }
`;

const STATIC_LAYOUT_VARIANTS_QUERY = `
  query StorefrontStaticLayoutVariants($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      layout {
        themeRadiusPx
        headerSticky
        headerLogoVariant
        headerArrangement
        showHeaderLogo
        footerColumnsLayout
      }
    }
  }
`;

const STATIC_RECENT_ORDERS_QUERY = `
  query StorefrontStaticRecentOrders($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      recentOrders {
        enabled
        itemCount
        intervalSeconds
        quietSeconds
        openLinksInNewTab
      }
    }
  }
`;

const STATIC_RECENT_ORDERS_CADENCE_QUERY = `
  query StorefrontStaticRecentOrdersCadence($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      recentOrders {
        enabled
        itemCount
        intervalSeconds
        quietSeconds
      }
    }
  }
`;

const STATIC_RECENT_ORDERS_LEGACY_QUERY = `
  query StorefrontStaticRecentOrdersLegacy($language: String) {
    storefrontConfig: funkycommerceStorefrontConfig(language: $language) {
      recentOrders {
        enabled
        itemCount
        intervalSeconds
      }
    }
  }
`;

const STATIC_PAYMENT_GATEWAYS_QUERY = `
  query StorefrontStaticPaymentGateways {
    paymentGateways {
      nodes {
        id
        title
        description
      }
    }
    storefrontConfig: funkycommerceStorefrontConfig {
      payments {
        blikEnabled
      }
      cryptoAssets {
        code
        label
        network
        wallet
        fiatRate
        qrUrl
      }
    }
  }
`;

const DEFAULT_STATIC_HEADER_CONTROLS = {
  baseCurrency: "EUR",
  currencySymbol: "€",
  features: {
    search: true,
    languages: true,
    currencies: true,
    account: true,
    push: true,
    readingList: true,
    wishlist: true,
    cart: true,
  },
  layout: {
    headerSearchVariant: "full-width",
    mobileMenuWidth: "standard",
    mobileMenuHeight: "full",
    showCodeControls: true,
    showHeaderSearchIcon: true,
    showHeaderLanguageSwitcher: true,
    showHeaderCurrencySwitcher: true,
    showHeaderDarkModeToggle: true,
    showHeaderAccountLink: true,
    showHeaderReadingListLink: true,
    showHeaderWishlistLink: true,
    showHeaderCartIcon: true,
  },
  assistant: {
    enabled: false,
    showHeader: false,
    showFixed: false,
    launcherLabel: "Open AI Assistant",
  },
  icons: {
    search: "search",
    theme: "moon",
    account: "user",
    push: "bell",
    readingList: "book-marked",
    wishlist: "heart",
    cart: "shopping-cart",
    menu: "menu",
    assistant: "sparkles",
  },
  media: {},
};

const DEFAULT_STATIC_CHROME = {
  storeName: "FunkyCommerce",
  tagline: "Modern storefront",
  logoUrl: "",
  iconUrl: "",
  promoHtml: "",
  showAnnouncementBar: false,
  announcementBarScrollEffect: true,
  showBreadcrumbs: true,
  navigationMenus: [],
  navigationItems: [],
  brandPalette: "violet",
  brandGradientStyle: "gradient",
  themeMaxWidthPx: 1280,
  themeRadiusPx: 16,
  headerSticky: true,
  headerLogoVariant: "text-image",
  headerArrangement: "classic",
  showHeaderLogo: true,
  footerColumnsLayout: "grid-4",
  customCss: "",
  fontFaceStyles: "",
  globalStyles: "",
  stylesheets: [],
  colors: [],
  headerControls: DEFAULT_STATIC_HEADER_CONTROLS,
  themeCredit: 'Made with <a href="https://superfunky.pro" target="_blank" rel="noopener noreferrer">FunkyCommerce WordPress theme</a> by <a href="https://codedletter.com" target="_blank" rel="noopener noreferrer">Coded Letter</a>.',
  showThemeCredit: true,
  recentOrders: {
    enabled: false,
    itemCount: 5,
    intervalSeconds: 10,
    quietSeconds: 8,
    openLinksInNewTab: true,
  },
  paymentGatewayCache: {
    gateways: [],
    blikEnabled: false,
    cryptoAssets: [],
  },
};

const COMMUNITY_BUILD_MEMBERS_QUERY = `
  query StorefrontCommunityBuildMembers {
    communityMembers {
      databaseId
      name
      communityHandle
      communityRole
      communityProfilePublic
    }
  }
`;

const COMMUNITY_BUILD_POSTS_QUERY = `
  query StorefrontCommunityBuildPosts($after: String, $language: LanguageCodeFilterEnum) {
    communityPosts(first: 100, after: $after, where: { status: PUBLISH, language: $language }) {
      nodes {
        communityTags { nodes { name slug } }
        author { node { databaseId } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const COMPATIBLE_COMMUNITY_BUILD_POSTS_QUERY = `
  query StorefrontCompatibleCommunityBuildPosts($after: String) {
    communityPosts(first: 100, after: $after, where: { status: PUBLISH }) {
      nodes {
        communityTags { nodes { name slug } }
        author { node { databaseId } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const DEFAULT_CSP = "default-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'inline-speculation-rules' https: blob:; script-src-elem 'self' 'unsafe-inline' 'unsafe-eval' 'inline-speculation-rules' https: blob:; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; style-src-elem 'self' 'unsafe-inline'; style-src-attr 'unsafe-inline'; connect-src 'self' https: wss:; frame-src 'self' https:; worker-src 'self' https: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'";
const DEFAULT_SECURITY_HEADERS = {
  "X-Frame-Options": "SAMEORIGIN",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "geolocation=(self), camera=(), microphone=(), payment=(self)",
  "Content-Security-Policy": DEFAULT_CSP,
};

const DEFAULT_STATIC_GENERATION_CONFIG = {
  frontendUrl: "",
  merchantPolicy: null,
  buildBadgeId: "",
  sitemapEnabled: true,
  robotsEnabled: true,
  robotsTxt: "User-agent: *\nAllow: /",
  llmsEnabled: false,
  llmsTxt: "",
  llmsFullEnabled: false,
  llmsFullTxt: "",
  aiBrandVoiceEnabled: false,
  aiBrandVoice: "",
  aiProductsEnabled: false,
  aiProductsJsonld: "{}",
  aiRankingEnabled: false,
  aiRankingSignals: "",
  aiFaqEnabled: false,
  aiFaqJson: "[]",
  aiCatalogEnabled: false,
  aiCatalogJson: "{}",
  ardEnabled: false,
  ardJson: '{"entries":[]}',
  aiDefenseEnabled: false,
  aiDefenseTxt: "",
  appleMerchantFile: "",
  redirectRules: "[]",
  netlifyRedirects: "",
  netlifyHeaders: "",
  securityHeadersEnabled: true,
  securityHeaders: JSON.stringify(DEFAULT_SECURITY_HEADERS),
  gtmContainerId: "",
  headScripts: "",
  bodyScripts: "",
  footerScripts: "",
};

function escapeAttribute(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function decodeAttributeEntities(value) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function withTrailingSlash(pathname) {
  if (!pathname || pathname === "/") return "/";
  return /\.[a-z0-9]+$/i.test(pathname) || pathname.endsWith("/") ? pathname : `${pathname}/`;
}

function frontendUrl(value, fallbackPath = "/") {
  if (!effectiveSiteUrl) return value || "";
  if (!value) return `${effectiveSiteUrl}${withTrailingSlash(fallbackPath)}`;
  try {
    const parsed = new URL(value, effectiveSiteUrl);
    return `${effectiveSiteUrl}${withTrailingSlash(parsed.pathname)}${parsed.search}`;
  } catch {
    return `${effectiveSiteUrl}${withTrailingSlash(fallbackPath)}`;
  }
}

function renderSeoHead(route, configuredSiteName = "FunkyCommerce", currency = "EUR") {
  const canonical = frontendUrl(route.canonical, route.path);
  const siteName = route.opengraphSiteName?.trim() || configuredSiteName || "FunkyCommerce";
  const description = route.description?.trim() || `Explore ${siteName}.`;
  const title = route.title?.trim() || siteName;
  const robots = route.robots || (route.indexable ? "index, follow" : "noindex, follow");
  const image = route.image;
  const imageType = image?.type || imageTypeFromUrl(image?.url);
  const tags = [
    `<title data-storefront-seo>${escapeAttribute(title)}</title>`,
    `<meta data-storefront-seo name="description" content="${escapeAttribute(description)}" />`,
    route.keywords ? `<meta data-storefront-seo name="keywords" content="${escapeAttribute(route.keywords)}" />` : "",
    `<meta data-storefront-seo name="robots" content="${escapeAttribute(robots)}" />`,
    route.opengraphAuthor ? `<meta data-storefront-seo name="author" content="${escapeAttribute(route.opengraphAuthor)}" />` : "",
    canonical ? `<link data-storefront-seo rel="canonical" href="${escapeAttribute(canonical)}" />` : "",
    `<meta data-storefront-seo property="og:type" content="${escapeAttribute(route.opengraphType || "website")}" />`,
    `<meta data-storefront-seo property="og:title" content="${escapeAttribute(route.opengraphTitle || title)}" />`,
    `<meta data-storefront-seo property="og:description" content="${escapeAttribute(route.opengraphDescription || description)}" />`,
    canonical ? `<meta data-storefront-seo property="og:url" content="${escapeAttribute(canonical)}" />` : "",
    `<meta data-storefront-seo property="og:site_name" content="${escapeAttribute(siteName)}" />`,
    `<meta data-storefront-seo name="apple-mobile-web-app-title" content="${escapeAttribute(siteName)}" />`,
    `<meta data-storefront-seo property="og:locale" content="${escapeAttribute(route.lang || defaultLanguage)}" />`,
    image ? `<meta data-storefront-seo property="og:image" content="${escapeAttribute(image.url)}" />` : "",
    image?.url?.startsWith("https://") ? `<meta data-storefront-seo property="og:image:secure_url" content="${escapeAttribute(image.url)}" />` : "",
    imageType ? `<meta data-storefront-seo property="og:image:type" content="${escapeAttribute(imageType)}" />` : "",
    image?.width ? `<meta data-storefront-seo property="og:image:width" content="${image.width}" />` : "",
    image?.height ? `<meta data-storefront-seo property="og:image:height" content="${image.height}" />` : "",
    image?.alt ? `<meta data-storefront-seo property="og:image:alt" content="${escapeAttribute(image.alt)}" />` : "",
    route.opengraphPublishedTime ? `<meta data-storefront-seo property="article:published_time" content="${escapeAttribute(route.opengraphPublishedTime)}" />` : "",
    route.opengraphModifiedTime ? `<meta data-storefront-seo property="article:modified_time" content="${escapeAttribute(route.opengraphModifiedTime)}" />` : "",
    route.opengraphAuthor ? `<meta data-storefront-seo property="article:author" content="${escapeAttribute(route.opengraphAuthor)}" />` : "",
    route.opengraphPublisher ? `<meta data-storefront-seo property="article:publisher" content="${escapeAttribute(route.opengraphPublisher)}" />` : "",
    `<meta data-storefront-seo name="twitter:card" content="${image ? "summary_large_image" : "summary"}" />`,
    `<meta data-storefront-seo name="twitter:title" content="${escapeAttribute(route.twitterTitle || route.opengraphTitle || title)}" />`,
    `<meta data-storefront-seo name="twitter:description" content="${escapeAttribute(route.twitterDescription || route.opengraphDescription || description)}" />`,
    image ? `<meta data-storefront-seo name="twitter:image" content="${escapeAttribute(image.url)}" />` : "",
    image?.alt ? `<meta data-storefront-seo name="twitter:image:alt" content="${escapeAttribute(image.alt)}" />` : "",
  ].filter(Boolean);
  const baseStructuredData = {
    "@context": "https://schema.org",
    "@type": route.schemaType || (route.opengraphType === "article" ? "Article" : "WebPage"),
    name: title,
    ...(route.opengraphType === "article" ? { headline: route.opengraphTitle || title } : {}),
    description,
    url: canonical || undefined,
    inLanguage: route.lang || defaultLanguage,
    image: image
      ? {
          "@type": "ImageObject",
          url: image.url,
          contentUrl: image.url,
          width: image.width,
          height: image.height,
          caption: image.alt || undefined,
        }
      : undefined,
    datePublished: route.opengraphPublishedTime || undefined,
    dateModified: route.opengraphModifiedTime || undefined,
    author: route.opengraphAuthor ? { "@type": "Person", name: route.opengraphAuthor } : undefined,
  };
  const structuredData = buildStaticStructuredData({
    route,
    base: baseStructuredData,
    value: route.structuredSource,
    currency,
    siteName,
    merchantPolicy: parseMerchantPolicy(staticGenerationConfig.merchantPolicy),
    absoluteUrl: (path) => frontendUrl(path, path),
  });
  tags.push(`<script data-storefront-seo type="application/ld+json">${JSON.stringify(structuredData).replaceAll("<", "\\u003c")}</script>`);
  const isHome = route.path === "/" || route.path === normalizeLanguageRoutePath("/", route.lang, configuredLanguageCodes);
  const organization = isHome ? merchantOrganization(parseMerchantPolicy(staticGenerationConfig.merchantPolicy), siteName, effectiveSiteUrl) : undefined;
  if (organization) {
    tags.push(`<script data-storefront-seo type="application/ld+json">${JSON.stringify(organization).replaceAll("<", "\\u003c")}</script>`);
  }
  const crumbs = staticBreadcrumbs(route, configuredLanguageCodes);
  if (crumbs.length > 1) {
    const breadcrumbData = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((breadcrumb, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: breadcrumb.name,
        ...(breadcrumb.url ? { item: frontendUrl(breadcrumb.url) } : {}),
      })),
    };
    tags.push(`<script data-storefront-seo type="application/ld+json">${JSON.stringify(breadcrumbData).replaceAll("<", "\\u003c")}</script>`);
  }
  return tags.join("\n    ");
}

function imageTypeFromUrl(value) {
  const extension = value?.match(/\.(avif|gif|jpe?g|png|webp)(?:[?#]|$)/i)?.[1]?.toLowerCase();
  if (!extension) return "";
  if (extension === "jpg") return "image/jpeg";
  return `image/${extension}`;
}

class GraphqlResponseError extends Error {
  constructor(errors) {
    super(errors.map(({ message }) => message).join("; "));
    this.name = "GraphqlResponseError";
    this.errors = errors;
  }
}

class GraphqlHttpError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "GraphqlHttpError";
    this.status = status;
    this.retryable = status === 429 || status >= 500;
  }
}

const GRAPHQL_REQUEST_COOLDOWN_MS = 250;
const STATIC_CONTENT_REQUEST_COOLDOWN_MS = 250;
const STATIC_CONTENT_CONCURRENCY = 4;
let graphqlRequestQueue = Promise.resolve();
let graphqlTransportFailure = null;

function isBackendTimeoutError(error) {
  return isBackendTransportTimeout(error);
}

async function withSerializedGraphqlRequest(run) {
  const previous = graphqlRequestQueue;
  let release;
  graphqlRequestQueue = new Promise((resolveQueue) => {
    release = resolveQueue;
  });
  await previous;
  try {
    return await run();
  } finally {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, GRAPHQL_REQUEST_COOLDOWN_MS));
    release();
  }
}

async function requestGraphql(
  query,
  variables,
  operationLabel,
  {
    optionalField,
    optionalRootField,
    attempts = 2,
    timeoutMs = 20_000,
  } = {},
) {
  if (graphqlTransportFailure) {
    throw new Error(
      `GraphQL backend circuit is open after ${graphqlTransportFailure.operationLabel} timed out.`,
      { cause: graphqlTransportFailure.error },
    );
  }
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await withSerializedGraphqlRequest(() => fetch(graphqlEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(graphqlRequestOrigin ? { Origin: graphqlRequestOrigin } : {}),
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(timeoutMs),
      }));
      if (!response.ok) {
        throw new GraphqlHttpError(
          `${operationLabel} failed with status ${response.status}`,
          response.status,
        );
      }

      const payload = await response.json();
      if (payload.errors?.length) {
        if (optionalRootField && hasOnlyMissingRootField(payload.errors, optionalRootField)) {
          return { data: payload.data || {} };
        }
        if (
          optionalField
          && hasOnlyMissingField(payload.errors, optionalField.fieldName, optionalField.typeName)
        ) {
          return { data: payload.data || {} };
        }
        throw new GraphqlResponseError(payload.errors);
      }
      return payload;
    } catch (error) {
      lastError = error;
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      if (timedOut) {
        graphqlTransportFailure = { operationLabel, error };
      }
      const retryable = error instanceof GraphqlHttpError && error.retryable;
      if (timedOut || error instanceof GraphqlResponseError || !retryable) {
        throw error;
      }
      if (attempt < attempts) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, attempt * 500));
      }
    }
  }
  throw lastError;
}

async function discoverStaticGenerationConfig() {
  if (!graphqlEndpoint) return DEFAULT_STATIC_GENERATION_CONFIG;
  const payload = await requestGraphql(
    STATIC_GENERATION_CONFIG_QUERY,
    {},
    "WPGraphQL static-generation configuration",
    { optionalRootField: "funkycommerceStaticGenerationConfig", attempts: 1 },
  );
  const serialized = payload.data?.funkycommerceStaticGenerationConfig;
  if (serialized == null) return DEFAULT_STATIC_GENERATION_CONFIG;
  if (typeof serialized !== "string") throw new Error("WPGraphQL returned no static-generation configuration");
  const parsed = JSON.parse(serialized);
  return { ...DEFAULT_STATIC_GENERATION_CONFIG, ...parsed };
}

async function discoverStaticChrome() {
  if (!graphqlEndpoint) return DEFAULT_STATIC_CHROME;
  const payload = await requestGraphql(
    STATIC_CHROME_QUERY,
    { language: defaultLanguage },
    "storefront static chrome",
  );
  const storefrontConfig = payload.data?.storefrontConfig;
  const branding = storefrontConfig?.branding;
  const layout = storefrontConfig?.layout;
  const themeStyles = payload.data?.themeStyles;
  const colors = themeStyles?.colors;
  let decoration = null;
  let headerControls = null;
  let headerAssistant = null;
  let footerCredit = null;
  let layoutVariants = null;
  let recentOrders = null;
  let paymentGateways = null;
  try {
    decoration = await requestGraphql(
      STATIC_CHROME_DECORATION_QUERY,
      { language: defaultLanguage },
      "storefront static chrome decoration",
    );
  } catch (error) {
    console.warn(
      `Static navigation decoration unavailable; preserving style-critical chrome: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    paymentGateways = await requestGraphql(
      STATIC_PAYMENT_GATEWAYS_QUERY,
      {},
      "storefront payment gateways",
      { attempts: 1 },
    );
  } catch (error) {
    console.warn(
      `Payment gateways unavailable for prerender caching; checkout will refresh them at runtime: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    headerControls = await requestGraphql(
      STATIC_HEADER_CONTROLS_QUERY,
      { language: defaultLanguage },
      "storefront static header controls",
    );
  } catch (error) {
    console.warn(
      `Static header controls unavailable; using stable defaults: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    headerAssistant = await requestGraphql(
      STATIC_HEADER_ASSISTANT_QUERY,
      { language: defaultLanguage },
      "storefront static header assistant",
    );
  } catch (error) {
    console.warn(
      `Static header assistant unavailable; preserving stable controls: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    footerCredit = await requestGraphql(
      STATIC_FOOTER_CREDIT_QUERY,
      { language: defaultLanguage },
      "storefront static footer credit",
      { attempts: 1 },
    );
  } catch (error) {
    console.warn(
      `Static footer credit unavailable; using the required free-theme attribution: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    layoutVariants = await requestGraphql(
      STATIC_LAYOUT_VARIANTS_QUERY,
      { language: defaultLanguage },
      "storefront static layout variants",
      { attempts: 1 },
    );
  } catch (error) {
    console.warn(
      `Static layout variants unavailable; using stable header and footer layouts: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    recentOrders = await requestGraphql(
      STATIC_RECENT_ORDERS_QUERY,
      { language: defaultLanguage },
      "storefront recent-order controls",
      { attempts: 1 },
    );
  } catch (error) {
    try {
      recentOrders = await requestGraphql(
        STATIC_RECENT_ORDERS_CADENCE_QUERY,
        { language: defaultLanguage },
        "storefront recent-order cadence controls",
        { attempts: 1 },
      );
      console.warn(
        `Recent-order link-target controls are unavailable on this backend; using the safe new-tab default: ${error instanceof Error ? error.message : String(error)}`,
      );
    } catch (cadenceError) {
      try {
        recentOrders = await requestGraphql(
          STATIC_RECENT_ORDERS_LEGACY_QUERY,
          { language: defaultLanguage },
          "legacy storefront recent-order controls",
          { attempts: 1 },
        );
        console.warn(
          `Recent-order quiet-time controls are unavailable on this backend; using the default quiet interval: ${cadenceError instanceof Error ? cadenceError.message : String(cadenceError)}`,
        );
      } catch (legacyError) {
        console.warn(
          `Recent-order controls unavailable; keeping notifications disabled: ${legacyError instanceof Error ? legacyError.message : String(legacyError)}`,
        );
      }
    }
  }
  const decorationBranding = decoration?.data?.storefrontConfig?.branding;
  const decorationLayout = decoration?.data?.storefrontConfig?.layout;
  const controls = headerControls?.data?.storefrontConfig;
  const assistantControls = headerAssistant?.data?.storefrontConfig;
  const assistantConfig = assistantControls?.aiAssistant;
  const footerCreditConfig = footerCredit?.data?.storefrontConfig?.footer;
  const layoutVariantConfig = layoutVariants?.data?.storefrontConfig?.layout;
  const recentOrdersConfig = recentOrders?.data?.storefrontConfig?.recentOrders;
  const gatewayNodes = paymentGateways?.data?.paymentGateways?.nodes;
  const cryptoAssets = paymentGateways?.data?.storefrontConfig?.cryptoAssets;
  const blikEnabled = paymentGateways?.data?.storefrontConfig?.payments?.blikEnabled === true;
  const controlFeatures = controls?.features;
  const controlLayout = controls?.layout;
  const baseCurrency = typeof controls?.baseCurrency === "string" && controls.baseCurrency.trim()
    ? controls.baseCurrency.trim().toUpperCase()
    : DEFAULT_STATIC_HEADER_CONTROLS.baseCurrency;
  const selectedCurrency = Array.isArray(controls?.currencies)
    ? controls.currencies.find((currency) => currency?.code?.toUpperCase() === baseCurrency)
    : null;
  const menus = Array.isArray(decoration?.data?.menus?.nodes) ? decoration.data.menus.nodes : [];
  const headerMenu = staticHeaderMenu(menus, defaultLanguage);
  return {
    storeName: typeof branding?.storeName === "string" && branding.storeName.trim()
      ? branding.storeName.trim()
      : DEFAULT_STATIC_CHROME.storeName,
    tagline: typeof branding?.tagline === "string" && branding.tagline.trim()
      ? branding.tagline.trim()
      : DEFAULT_STATIC_CHROME.tagline,
    logoUrl: safeStaticMediaUrl(branding?.logoUrl),
    iconUrl: safeStaticMediaUrl(decorationBranding?.iconUrl),
    promoHtml: sanitizeCmsHtml(decorationBranding?.promoHtml || ""),
    showAnnouncementBar: decorationLayout?.showAnnouncementBar === true,
    announcementBarScrollEffect: decorationLayout?.announcementBarScrollEffect !== false,
    showBreadcrumbs: decorationLayout?.showBreadcrumbs !== false,
    navigationMenus: menus,
    navigationItems: staticNavigationItems(headerMenu?.menuItems?.nodes),
    brandPalette: typeof layout?.brandPalette === "string"
      ? layout.brandPalette
      : DEFAULT_STATIC_CHROME.brandPalette,
    brandGradientStyle: layout?.brandGradientStyle === "flat" ? "flat" : "gradient",
    themeMaxWidthPx: Number.isInteger(layout?.themeMaxWidthPx)
      && layout.themeMaxWidthPx >= 960
      && layout.themeMaxWidthPx <= 1920
      ? layout.themeMaxWidthPx
      : DEFAULT_STATIC_CHROME.themeMaxWidthPx,
    themeRadiusPx: Number.isInteger(layoutVariantConfig?.themeRadiusPx)
      ? layoutVariantConfig.themeRadiusPx
      : DEFAULT_STATIC_CHROME.themeRadiusPx,
    headerSticky: layoutVariantConfig?.headerSticky !== false,
    headerLogoVariant: ["text", "image", "text-image"].includes(layoutVariantConfig?.headerLogoVariant)
      ? layoutVariantConfig.headerLogoVariant
      : DEFAULT_STATIC_CHROME.headerLogoVariant,
    headerArrangement: ["classic", "single-row", "centered", "island"].includes(layoutVariantConfig?.headerArrangement)
      ? layoutVariantConfig.headerArrangement
      : DEFAULT_STATIC_CHROME.headerArrangement,
    showHeaderLogo: layoutVariantConfig?.showHeaderLogo !== false,
    footerColumnsLayout: ["grid-1", "grid-2-wide", "grid-3", "grid-4", "grid-5", "grid-6", "grid-7", "accordion-single"].includes(layoutVariantConfig?.footerColumnsLayout)
      ? layoutVariantConfig.footerColumnsLayout
      : DEFAULT_STATIC_CHROME.footerColumnsLayout,
    recentOrders: {
      enabled: recentOrdersConfig?.enabled === true,
      itemCount: Math.max(1, Math.min(10, Number(recentOrdersConfig?.itemCount) || 5)),
      intervalSeconds: Math.max(3, Math.min(300, Number(recentOrdersConfig?.intervalSeconds) || 10)),
      quietSeconds: Math.max(2, Math.min(300, Number(recentOrdersConfig?.quietSeconds) || 8)),
      openLinksInNewTab: recentOrdersConfig?.openLinksInNewTab !== false,
    },
    paymentGatewayCache: {
      gateways: Array.isArray(gatewayNodes) ? gatewayNodes : [],
      blikEnabled,
      cryptoAssets: Array.isArray(cryptoAssets) ? cryptoAssets : [],
    },
    customCss: boundedStaticCss(themeStyles?.customCss, "WordPress custom CSS", 256_000),
    fontFaceStyles: boundedStaticCss(themeStyles?.fontFaceStyles, "WordPress font-face CSS", 128_000),
    globalStyles: boundedStaticCss(themeStyles?.globalStyles, "WordPress global CSS", 512_000),
    stylesheets: Array.isArray(themeStyles?.stylesheets) ? themeStyles.stylesheets : [],
    colors: Array.isArray(colors) ? colors : [],
    headerControls: {
      baseCurrency,
      currencySymbol: typeof selectedCurrency?.symbol === "string" && selectedCurrency.symbol.trim()
        ? selectedCurrency.symbol.trim()
        : baseCurrency,
      features: { ...DEFAULT_STATIC_HEADER_CONTROLS.features, ...controlFeatures },
      layout: { ...DEFAULT_STATIC_HEADER_CONTROLS.layout, ...controlLayout },
      assistant: {
        enabled: assistantConfig?.enabled === true,
        showHeader: assistantConfig?.showHeader === true || assistantConfig?.placement === "header",
        showFixed: assistantConfig?.showFixed === true || assistantConfig?.placement === "fixed",
        launcherLabel: DEFAULT_STATIC_HEADER_CONTROLS.assistant.launcherLabel,
      },
      icons: {
        ...DEFAULT_STATIC_HEADER_CONTROLS.icons,
        ...controls?.headerIcons,
        ...assistantControls?.headerIcons,
      },
      media: {
        ...DEFAULT_STATIC_HEADER_CONTROLS.media,
        ...controls?.headerIconMedia,
        ...assistantControls?.headerIconMedia,
      },
    },
    themeCredit: sanitizeCmsHtml(
      typeof footerCreditConfig?.themeCredit === "string" && footerCreditConfig.themeCredit.trim()
        ? footerCreditConfig.themeCredit
        : DEFAULT_STATIC_CHROME.themeCredit,
    ),
    showThemeCredit: footerCreditConfig?.showThemeCredit !== false,
  };
}

async function discoverLanguages() {
  if (!graphqlEndpoint) {
    backendLanguageFieldsAvailable = false;
    return [];
  }
  let payload;
  try {
    payload = await requestGraphql(
      LANGUAGES_QUERY,
      {},
      "WPGraphQL languages",
      { optionalRootField: "languages", attempts: expectedLanguages.length ? 1 : 3 },
    );
  } catch (error) {
    if (expectedLanguages.length) {
      backendLanguageFieldsAvailable = false;
      console.warn(
        `[prerender] WPGraphQL language discovery failed; using the configured locale contract: ${expectedLanguages.join(", ")}.`,
      );
      return expectedLanguages.map((locale) => ({
        routeCode: locale,
        backendCode: locale.toUpperCase(),
      }));
    }
    try {
      const response = await fetch(new URL("wp-json/pll/v1/languages", backendBaseUrl));
      if (response.ok) {
        const restLanguages = await response.json();
        if (!Array.isArray(restLanguages)) {
          throw new Error("Polylang REST returned a non-array language payload");
        }
        const languages = restLanguages.flatMap((language) => {
          const routeCode = typeof language?.slug === "string" ? language.slug.trim().toLowerCase() : "";
          return routeCode
            ? [{
                routeCode,
                backendCode: routeCode.toUpperCase(),
                isDefault: language?.is_default === true,
              }]
            : [];
        });
        if (languages.length) {
          defaultLanguage = languages.find(({ isDefault }) => isDefault)?.routeCode || defaultLanguage;
          backendLanguageFieldsAvailable = false;
          console.warn("[prerender] WPGraphQL language discovery failed; using Polylang REST languages.");
          return languages;
        }
      } else if (response.status !== 404) {
        throw new Error(`Polylang REST language discovery failed with status ${response.status}`);
      }
    } catch (restError) {
      console.warn(
        `[prerender] Polylang REST language discovery failed: ${restError instanceof Error ? restError.message : String(restError)}`,
      );
    }
    throw error;
  }
  const languages = (payload.data?.languages || [])
    .flatMap(({ slug, code }) => {
      const routeCode = (slug || code || "").trim().toLowerCase();
      const backendCode = (code || "").trim().toUpperCase();
      return routeCode && backendCode ? [{ routeCode, backendCode }] : [];
    });
  const hasGraphqlLanguages = languages.length > 0;
  if (!languages.length) {
    const configPayload = await requestGraphql(
      STOREFRONT_CONFIG_LANGUAGES_QUERY,
      {},
      "storefront config languages",
      { optionalRootField: "funkycommerceStorefrontConfig", attempts: 1 },
    );
    for (const language of configPayload.data?.storefrontConfig?.languages || []) {
      const routeCode = typeof language?.code === "string" ? language.code.trim().toLowerCase() : "";
      if (routeCode) {
        languages.push({
          routeCode,
          backendCode: routeCode.toUpperCase(),
        });
      }
    }
  }
  try {
    const response = await fetch(new URL("wp-json/pll/v1/languages", backendBaseUrl), {
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const restLanguages = await response.json();
      const defaultRouteCode = Array.isArray(restLanguages)
        ? restLanguages.find((language) => language?.is_default === true)?.slug?.trim().toLowerCase()
        : "";
      if (defaultRouteCode && languages.some(({ routeCode }) => routeCode === defaultRouteCode)) {
        defaultLanguage = defaultRouteCode;
        languages.sort(({ routeCode }) => routeCode === defaultRouteCode ? -1 : 1);
      }
    }
  } catch (error) {
    console.warn(
      `[prerender] Polylang default-language discovery failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!hasGraphqlLanguages && languages[0]) {
    defaultLanguage = languages[0].routeCode;
  }
  backendLanguageFieldsAvailable = hasGraphqlLanguages;
  return languages;
}

async function discoverRouteSeoSupport() {
  if (!graphqlEndpoint) return false;
  const payload = await requestGraphql(
    ROUTE_SEO_SUPPORT_QUERY,
    {},
    "WPGraphQL route SEO support",
    { optionalField: { fieldName: "seo", typeName: "Post" }, attempts: 1 },
  );
  return Boolean(payload.data?.posts);
}

async function discoverPublicRobotsSupport() {
  if (!graphqlEndpoint) return false;
  const payload = await requestGraphql(
    PUBLIC_ROBOTS_SUPPORT_QUERY,
    {},
    "Storefront public robots support",
    { optionalField: { fieldName: "funkycommercePublicRobots", typeName: "Page" }, attempts: 1 },
  );
  return Boolean(payload.data?.pages);
}

async function discoverRouteNodes(query, connections, operationLabel) {
  const discoveredNodes = [];
  let readingSettings;
  const cursors = Object.fromEntries(connections.map(({ cursorName }) => [cursorName, null]));
  const complete = Object.fromEntries(connections.map(({ responseName }) => [responseName, false]));

  while (!Object.values(complete).every(Boolean)) {
    const payload = await requestGraphql(
      query,
      cursors,
      operationLabel,
      { attempts: 2, timeoutMs: 60_000 },
    );
    readingSettings ||= payload.data?.readingSettings;

    for (const { responseName, cursorName, routeConnectionName } of connections) {
      if (complete[responseName]) continue;
      const connection = payload.data?.[responseName];
      if (!connection) throw new Error(`${operationLabel} omitted ${responseName}`);

      for (const node of connection.nodes || []) {
        discoveredNodes.push({ node, connectionName: routeConnectionName });
      }

      const { hasNextPage, endCursor } = connection.pageInfo || {};
      if (typeof hasNextPage !== "boolean") {
        throw new Error(`${operationLabel} omitted pagination metadata for ${responseName}`);
      }
      if (hasNextPage && (!endCursor || endCursor === cursors[cursorName])) {
        throw new Error(`${operationLabel} returned an incomplete pagination cursor for ${responseName}`);
      }
      complete[responseName] = !hasNextPage;
      cursors[cursorName] = endCursor;
    }
  }

  return { discoveredNodes, readingSettings };
}

const CORE_ROUTE_CONNECTIONS = [
  { responseName: "pages", cursorName: "pageAfter", routeConnectionName: "contentNodes" },
  { responseName: "posts", cursorName: "postAfter", routeConnectionName: "contentNodes" },
  { responseName: "categories", cursorName: "categoryAfter", routeConnectionName: "terms" },
  { responseName: "tags", cursorName: "tagAfter", routeConnectionName: "terms" },
  { responseName: "users", cursorName: "userAfter", routeConnectionName: "users" },
];

async function discoverCoreRouteNodesIndividually({ multilingual, publicRobots, specialPages, shopPages, translations, seo }) {
  const discoveredNodes = [];
  let readingSettings;
  for (const connection of CORE_ROUTE_CONNECTIONS) {
    const result = await discoverRouteNodes(
      buildCoreRoutesQuery({
        connections: [connection.responseName],
        multilingual,
        publicRobots,
        specialPages,
        shopPages,
        translations,
        seo,
      }),
      [connection],
      `WPGraphQL ${connection.responseName} route discovery`,
    );
    discoveredNodes.push(...result.discoveredNodes);
    readingSettings ||= result.readingSettings;
  }
  return { discoveredNodes, readingSettings };
}

async function discoverStandardWordPressRoutes({
  multilingual,
  publicRobots,
  specialPages,
  shopPages,
  translations,
  seo,
}) {
  try {
    return await discoverRouteNodes(
      buildCoreRoutesQuery({
        multilingual,
        publicRobots,
        specialPages,
        shopPages,
        translations,
        seo,
      }),
      CORE_ROUTE_CONNECTIONS,
      "WPGraphQL standard route discovery",
    );
  } catch (error) {
    if (!shouldRetryIsolatedRoutes(error)) {
      throw error;
    }
    if (graphqlTransportFailure?.operationLabel === "WPGraphQL standard route discovery") {
      graphqlTransportFailure = null;
    }
    console.warn(
      `[prerender] Combined core route discovery failed; retrying isolated WordPress connections: ${error.message}`,
    );
    return discoverCoreRouteNodesIndividually({
      multilingual,
      publicRobots,
      specialPages,
      shopPages,
      translations,
      seo,
    });
  }
}

async function discoverSpecialPageSupport() {
  if (!graphqlEndpoint) return false;
  const payload = await requestGraphql(
    SPECIAL_PAGE_SUPPORT_QUERY,
    {},
    "Storefront special page support",
    { optionalField: { fieldName: "isTermsPage", typeName: "Page" }, attempts: 1 },
  );
  return Boolean(payload.data?.pages);
}

async function discoverShopPageSupport() {
  if (!graphqlEndpoint) return false;
  const payload = await requestGraphql(
    SHOP_PAGE_SUPPORT_QUERY,
    {},
    "Storefront shop page support",
    { optionalField: { fieldName: "isShopPage", typeName: "Page" }, attempts: 1 },
  );
  return Boolean(payload.data?.pages);
}

async function discoverCmsRoutes({
  publicRobotsSupported = false,
  seoSupported = false,
  specialPagesSupported = false,
  shopPagesSupported = false,
} = {}) {
  if (!graphqlEndpoint) return [];

  const multilingual = backendLanguageFieldsAvailable && configuredLanguageCodes.length > 0;
  const routeConnections = [
    { responseName: "contentNodes", cursorName: "contentAfter", routeConnectionName: "contentNodes" },
    { responseName: "terms", cursorName: "termAfter", routeConnectionName: "terms" },
    { responseName: "users", cursorName: "userAfter", routeConnectionName: "users" },
  ];
  const discoverGenericRouteNodesIndividually = async (queryOptions, operationLabel) => {
    const discoveredNodes = [];
    let readingSettings;
    for (const connection of routeConnections) {
      const result = await discoverRouteNodes(
        buildRoutesQuery({
          ...queryOptions,
          connections: [connection.responseName],
        }),
        [connection],
        `${operationLabel} ${connection.responseName}`,
      );
      discoveredNodes.push(...result.discoveredNodes);
      readingSettings ||= result.readingSettings;
    }
    return { discoveredNodes, readingSettings };
  };
  let discovery;
  try {
    discovery = await discoverGenericRouteNodesIndividually(
      {
        commerce: commerceRoutesAvailable,
        multilingual,
        publicRobots: publicRobotsSupported,
        specialPages: specialPagesSupported,
        shopPages: shopPagesSupported,
        translations: configuredLanguageCodes.length > 1,
        seo: seoSupported,
      },
      "WPGraphQL route discovery",
    );
  } catch (error) {
    const commerceMetadataUnavailable = commerceRoutesAvailable && (
      (
        error instanceof GraphqlResponseError
        && hasOnlyOptionalRouteSchemaErrors(error.errors, COMMERCE_ROUTE_TYPES)
      )
      || (
        !backendLanguageFieldsAvailable
        && error instanceof GraphqlHttpError
        && error.status >= 500
      )
    );
    if (commerceMetadataUnavailable) {
      const compatibilityReason = error instanceof GraphqlResponseError
        ? "WooGraphQL route types are unavailable"
        : "WooCommerce multilingual route metadata is unavailable";
      console.warn(
        `[prerender] ${compatibilityReason}; retrying route discovery without commerce metadata.`,
      );
      try {
        discovery = await discoverGenericRouteNodesIndividually(
          {
            commerce: false,
            communityLanguage: false,
            multilingual,
            publicRobots: publicRobotsSupported,
            specialPages: specialPagesSupported,
            shopPages: shopPagesSupported,
            translations: configuredLanguageCodes.length > 1,
            seo: seoSupported,
          },
          "WPGraphQL route discovery without commerce metadata",
        );
      } catch (compatibilityError) {
        if (
          !(compatibilityError instanceof GraphqlHttpError)
          || compatibilityError.status < 500
        ) {
          throw compatibilityError;
        }
        console.warn(
          "[prerender] Generic non-commerce route discovery failed; retrying standard WordPress connections.",
        );
        discovery = await discoverStandardWordPressRoutes({
          multilingual,
          publicRobots: publicRobotsSupported,
          specialPages: specialPagesSupported,
          shopPages: shopPagesSupported,
          translations: configuredLanguageCodes.length > 1,
          seo: seoSupported,
        });
      }
    } else if (
      commerceRoutesAvailable
      || backendProfile === "full"
    ) {
      throw error;
    } else {
      console.warn(
        `Generic route discovery unavailable for the ${backendProfile} profile; retrying standard free connections: ${error instanceof Error ? error.message : String(error)}`,
      );
      discovery = await discoverStandardWordPressRoutes({
        multilingual,
        publicRobots: publicRobotsSupported,
        specialPages: specialPagesSupported,
        shopPages: shopPagesSupported,
        translations: configuredLanguageCodes.length > 1,
        seo: seoSupported,
      });
    }
  }

  if (!discovery.discoveredNodes.some(({ connectionName }) => connectionName === "contentNodes")) {
    console.warn(
      "[prerender] Generic content route discovery returned no nodes; retrying standard WordPress connections.",
    );
    discovery = await discoverStandardWordPressRoutes({
      multilingual,
      publicRobots: publicRobotsSupported,
      specialPages: specialPagesSupported,
      shopPages: shopPagesSupported,
      translations: configuredLanguageCodes.length > 1,
      seo: seoSupported,
    });
  }

  const { discoveredNodes, readingSettings } = discovery;
  if (!readingSettings) throw new Error("WPGraphQL route discovery omitted readingSettings");
  const frontPageIds = new Set();
  if (readingSettings.showOnFront === "page") {
    if (!readingSettings.pageOnFront) {
      throw new Error("WordPress is configured for a static homepage without a pageOnFront");
    }
    let configuredFrontPage = discoveredNodes.find(
      ({ node, connectionName }) =>
        connectionName === "contentNodes"
        && node?.__typename === "Page"
        && node.databaseId === readingSettings.pageOnFront,
    )?.node;
    if (!configuredFrontPage) {
      const payload = await requestGraphql(
        buildConfiguredFrontPageQuery({
          multilingual,
          publicRobots: publicRobotsSupported,
          specialPages: specialPagesSupported,
          shopPages: shopPagesSupported,
          translations: configuredLanguageCodes.length > 1,
          seo: seoSupported,
        }),
        { databaseId: readingSettings.pageOnFront },
        "WPGraphQL configured front page discovery",
        { attempts: 2, timeoutMs: 60_000 },
      );
      configuredFrontPage = payload.data?.page;
      if (
        configuredFrontPage?.__typename !== "Page"
        || configuredFrontPage.databaseId !== readingSettings.pageOnFront
      ) {
        throw new Error(`The configured static front page ${readingSettings.pageOnFront} was not discovered`);
      }
      discoveredNodes.push({ node: configuredFrontPage, connectionName: "contentNodes" });
    }
    frontPageIds.add(configuredFrontPage.databaseId);
    for (const translation of configuredFrontPage.translations || []) {
      if (translation?.databaseId) frontPageIds.add(translation.databaseId);
    }
  }
  const hasGraphqlBrandRoutes = discoveredNodes.some(({ node }) => node?.__typename === "ProductBrand");
  if (
    commerceRoutesAvailable
    && !discoveredNodes.some(({ node }) => COMMERCE_ROUTE_TYPES.includes(node?.__typename))
  ) {
    discoveredNodes.push(...await discoverStoreApiProductRouteNodes(backendBaseUrl));
  }
  if (commerceRoutesAvailable && configuredLanguageCodes.length <= 1 && !hasGraphqlBrandRoutes) {
    try {
      const brands = await discoverStoreApiBrandRouteNodes(backendBaseUrl);
      if (brands === null) {
        console.warn("[prerender] WooCommerce Store API brand discovery is unavailable; using GraphQL routes only.");
      } else {
        const knownBrandIds = new Set(discoveredNodes
          .filter(({ node }) => node?.__typename === "ProductBrand")
          .map(({ node }) => node.databaseId));
        discoveredNodes.push(...brands.filter(({ node }) => !knownBrandIds.has(node.databaseId)));
      }
    } catch (error) {
      console.warn("[prerender] WooCommerce Store API brand discovery failed; using GraphQL routes only.", error);
    }
  }

  return discoveredNodes.flatMap(({ node, connectionName }) => {
    const resolvedNode = node?.__typename === "Page"
      ? { ...node, isFrontPage: frontPageIds.has(node.databaseId) }
      : node;
    const route = cmsRouteFromNode(
      resolvedNode,
      connectionName,
      defaultLanguage,
      configuredLanguageCodes,
      staticChromeConfig.storeName,
    );
    if (!route) return [];
    const isDefaultFrontPage = resolvedNode?.__typename === "Page"
      && resolvedNode.isFrontPage
      && route.lang === defaultLanguage;
    if (!isDefaultFrontPage) return [route];
    const prefixedAlias = normalizeLanguageRoutePath("/", route.lang, configuredLanguageCodes);
    return prefixedAlias === route.path
      ? [route]
      : [route, { ...route, path: prefixedAlias, canonical: route.canonical || route.path }];
  });
}

const svgIntrinsicSizeCache = new Map();

async function resolveSvgIntrinsicSize(source) {
  if (svgIntrinsicSizeCache.has(source)) return svgIntrinsicSizeCache.get(source);

  const pendingSize = optionalSvgDimensions(async () => {
    let mediaUrl;
    try {
      mediaUrl = new URL(source);
    } catch {
      return null;
    }
    if (!graphqlEndpoint || mediaUrl.origin !== new URL(graphqlEndpoint).origin) return null;

    const response = await fetch(mediaUrl, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`SVG metadata request failed with status ${response.status}: ${mediaUrl}`);
    if (!response.body) throw new Error(`SVG metadata response had no body: ${mediaUrl}`);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let sourcePrefix = "";
    let bytesRead = 0;
    while (!sourcePrefix.match(/<svg\b[^>]*>/i)) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > 32_768) {
        await reader.cancel();
        throw new Error(`SVG metadata exceeded the 32 KB header limit: ${mediaUrl}`);
      }
      sourcePrefix += decoder.decode(value, { stream: true });
    }
    await reader.cancel();

    const svgTag = sourcePrefix.match(/<svg\b[^>]*>/i)?.[0];
    const viewBox = svgTag?.match(/\bviewBox=(["'])\s*[+-]?(?:\d*\.)?\d+\s+[+-]?(?:\d*\.)?\d+\s+((?:\d*\.)?\d+)\s+((?:\d*\.)?\d+)\s*\1/i);
    if (!viewBox) throw new Error(`SVG metadata has no valid viewBox: ${mediaUrl}`);
    const width = Number(viewBox[2]);
    const height = Number(viewBox[3]);
    if (!(width > 0 && height > 0)) throw new Error(`SVG metadata has invalid intrinsic dimensions: ${mediaUrl}`);
    return { width, height };
  }, source);

  svgIntrinsicSizeCache.set(source, pendingSize);
  return pendingSize;
}

async function optimizeStaticCmsHtml(html, { placeholders = false, eagerImages = false } = {}) {
  const normalizedHtml = addDefaultCmsIconDimensions(
    rewriteStaticProxiedMediaUrls(normalizeStaticShortcodes(html, { placeholders }), {
      backendBaseUrl,
      routes: publicMediaProxyRoutes,
      normalizeUrl: storefrontProxiedMediaUrl,
      decodeAttribute: decodeAttributeEntities,
      escapeAttribute,
    })
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
      .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s+srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s+(href|src|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript):[\s\S]*?\2/gi, "")
      .replace(/\s+style\s*=\s*(["'])(.*?)\1/gi, (_source, _quote, value) => {
        const sanitized = sanitizeCmsStyleAttribute(decodeAttributeEntities(value));
        return sanitized ? ` style="${escapeAttribute(sanitized)}"` : "";
      })
      .replace(/<(\/?)main\b/gi, "<$1div"),
  );
  const svgSources = [...normalizedHtml.matchAll(/<img\b[^>]*\ssrc=(["'])([^"']+\.svg(?:[?#][^"']*)?)\1[^>]*>/gi)]
    .map((match) => match[2].trim());
  const svgSizes = new Map(await Promise.all(
    [...new Set(svgSources)].map(async (source) => [source, await resolveSvgIntrinsicSize(source)]),
  ));
  const priorityImageIndex = selectStaticPriorityImageIndex(normalizedHtml);
  let imageIndex = 0;

  const optimizedHtml = normalizedHtml
    .replace(/<img\b([^>]*)>/gi, (_match, attributes) => {
      const isPriority = imageIndex === priorityImageIndex;
      imageIndex += 1;
      const source = attributes.match(/\ssrc=(["'])(.*?)\1/i)?.[2]?.trim();
      if (!source) return "";
      const isSvg = /\.svg(?:[?#]|$)/i.test(source);
      const width = Number.parseFloat(attributes.match(/\swidth=(["'])(.*?)\1/i)?.[2] || "");
      const height = Number.parseFloat(attributes.match(/\sheight=(["'])(.*?)\1/i)?.[2] || "");
      const isSmallImage = width > 0 && height > 0 && width <= 128 && height <= 128;
      const optimizedSource = staticImageCdnUrl(source, isSmallImage ? width : isPriority ? 1280 : 1024);
      const existingSizes = attributes.match(/\ssizes=(["'])(.*?)\1/i)?.[2]?.trim();
      let optimized = attributes
        .replace(/\s*\/\s*$/, "")
        .replace(/\sloading=(["']).*?\1/gi, "")
        .replace(/\sfetchpriority=(["']).*?\1/gi, "")
        .replace(/\ssrc=(["'])(.*?)\1/i, ` src="${optimizedSource}"`);
      if (optimizedSource !== source) {
        optimized = optimized
          .replace(/\ssrcset=(["'])(.*?)\1/gi, "")
          .replace(/\ssizes=(["'])(.*?)\1/gi, "");
        if (!isSmallImage) {
          optimized += ` srcset="${escapeAttribute(staticImageCdnSrcSet(source))}" sizes="${escapeAttribute(existingSizes || "100vw")}"`;
        }

        optimized += ` data-prerender-fallback-src="${escapeAttribute(source)}"`;
      }
      if (!/\salt=(["']).*?\1/i.test(optimized)) optimized += ' alt=""';
      if (!/\sdecoding=(["']).*?\1/i.test(optimized)) optimized += ' decoding="async"';
      const intrinsicSize = isSvg ? svgSizes.get(source) : null;
      if (intrinsicSize && !/\swidth=(["']).*?\1/i.test(optimized)) optimized += ` width="${intrinsicSize.width}"`;
      if (intrinsicSize && !/\sheight=(["']).*?\1/i.test(optimized)) optimized += ` height="${intrinsicSize.height}"`;
      optimized = staticImageLoadingAttributes(optimized, staticImageLoadingOptions(imageIndex - 1, isPriority, eagerImages));

      return `<img${optimized}>`;
    });
  return optimizedHtml.replace(
    /(<section\b[^>]*\bclass=(["'])[^"']*\bshortcode-prerender-hero\b[^"']*\2[^>]*\bdata-prerender-min-height=(["']))([^"']+)(\3[^>]*)(>)/gi,
    (source, prefix, _classQuote, _heightQuote, height, suffix, close) => (
      safeStaticCssLength(height)
        ? `${prefix}${height}${suffix} style="min-height:${height}"${close}`
        : source
    ),
  );
}

function selectStaticPriorityImageIndex(html) {
  const images = [...html.matchAll(/<img\b([^>]*)>/gi)];
  let fallbackIndex = -1;
  for (const [index, match] of images.entries()) {
    const attributes = match[1];
    const source = attributes.match(/\ssrc=(["'])(.*?)\1/i)?.[2]?.trim();
    if (!source) continue;
    if (fallbackIndex === -1) fallbackIndex = index;
    const width = Number.parseFloat(attributes.match(/\swidth=(["'])(.*?)\1/i)?.[2] || "");
    const height = Number.parseFloat(attributes.match(/\sheight=(["'])(.*?)\1/i)?.[2] || "");
    const isSmall = width > 0 && height > 0 && width <= 128 && height <= 128;
    if (!/\.svg(?:[?#]|$)/i.test(source) && !isSmall) return index;
  }
  return fallbackIndex;
}

function staticImageCdnUrl(source, width) {
  const isProductionBuild = process.env.CONTEXT === "production"
    || process.env.CMS_STATIC_GENERATION_REQUIRED === "true"
    || process.env.NETLIFY === "true";
  if (!isProductionBuild) return source;
  try {
    const mediaUrl = new URL(source);
    const isWordPressUpload = /^(?:v[0-9]+|dev|blog|shop|sample)\.superfunky\.pro$/i.test(mediaUrl.hostname)
      && mediaUrl.pathname.startsWith("/wp-content/uploads/")
      && /\.(?:avif|jpe?g|png|webp)$/i.test(mediaUrl.pathname);
    const isUnsplashImage = mediaUrl.hostname === "images.unsplash.com"
      && /^\/photo-[a-z0-9-]+$/i.test(mediaUrl.pathname);
    if (!isWordPressUpload && !isUnsplashImage) return source;
    const parameters = new URLSearchParams({
      url: mediaUrl.toString(),
      w: String(Math.max(1, Math.min(1920, Math.round(width)))),
      q: "75",
    });
    return `/.netlify/images?${parameters.toString()}`;
  } catch {
    return source;
  }
}

function staticImageCdnSrcSet(source) {
  return [480, 768, 1024, 1280, 1600]
    .map((width) => `${staticImageCdnUrl(source, width)} ${width}w`)
    .join(", ");
}

async function discoverCommunityRoutes() {
  if (!graphqlEndpoint) return [];

  const discovered = [];
  const memberPayload = await requestGraphql(
    COMMUNITY_BUILD_MEMBERS_QUERY,
    {},
    "WPGraphQL community member route discovery",
    { attempts: 2, timeoutMs: 10_000 },
  );
  if (!Array.isArray(memberPayload.data?.communityMembers)) {
    throw new Error("WPGraphQL community route discovery omitted communityMembers");
  }
  const eligibleMembers = memberPayload.data.communityMembers.filter((member) => {
    const handle = typeof member?.communityHandle === "string"
      ? member.communityHandle.trim()
      : "";
    return member?.communityProfilePublic === true
      && ["creator", "collaborator"].includes(member.communityRole)
      && Boolean(handle)
      && !handle.includes("/");
  });
  const eligibleMemberIds = new Set(eligibleMembers.map(({ databaseId }) => databaseId));
  const languages = configuredLanguages.length
    ? configuredLanguages
    : [{ routeCode: defaultLanguage, backendCode: defaultLanguage.toUpperCase() }];

  for (const { routeCode, backendCode } of languages) {
    for (const member of eligibleMembers) {
      const handle = member.communityHandle.trim();
      discovered.push({
        path: normalizeLanguageRoutePath(
          `/community/${encodeURIComponent(handle)}`,
          routeCode,
          configuredLanguageCodes,
        ),
        lang: routeCode,
        title: `${member.name?.trim() || `@${handle}`} | FunkyCommerce`,
        description: "View this community creator profile on FunkyCommerce.",
        source: "cms",
        type: "CommunityAuthor",
        indexable: true,
      });
    }

    if (!eligibleMemberIds.size) continue;

    const tags = new Map();
    let after = null;
    do {
      const payload = await requestGraphql(
        backendLanguageFieldsAvailable ? COMMUNITY_BUILD_POSTS_QUERY : COMPATIBLE_COMMUNITY_BUILD_POSTS_QUERY,
        backendLanguageFieldsAvailable ? { after, language: backendCode } : { after },
        `WPGraphQL ${routeCode} community tag route discovery`,
        { attempts: 2, timeoutMs: 10_000 },
      );
      const posts = payload.data?.communityPosts;
      if (!posts) throw new Error("WPGraphQL community route discovery omitted communityPosts");

      for (const post of posts.nodes || []) {
        if (!eligibleMemberIds.has(post?.author?.node?.databaseId)) continue;
        for (const tag of post.communityTags?.nodes || []) {
          const slug = typeof tag?.slug === "string" ? tag.slug.trim() : "";
          const name = typeof tag?.name === "string" ? tag.name.trim() : "";
          if (!slug || !name || slug.includes("/")) continue;
          tags.set(slug, name);
        }
      }

      if (!posts.pageInfo.hasNextPage) break;
      if (!posts.pageInfo.endCursor) {
        throw new Error("WPGraphQL community route discovery returned an incomplete pagination cursor");
      }
      after = posts.pageInfo.endCursor;
    } while (after);

    for (const [slug, name] of tags) {
      discovered.push({
        path: normalizeLanguageRoutePath(
          `/community-tag/${encodeURIComponent(slug)}`,
          routeCode,
          configuredLanguageCodes,
        ),
        lang: routeCode,
        title: `#${name} | FunkyCommerce`,
        description: `Browse published community posts tagged #${name}.`,
        source: "cms",
        type: "CommunityTag",
        indexable: true,
      });
    }
  }
  return discovered;
}

async function renderRoute(route, { notFoundDocument = false } = {}) {
  const routeChromeConfig = staticChromeConfigurationForRoute(route);
  const eagerImages = route.type === "Page" || route.type === "Post"
    || /^(?:SimpleProduct|VariableProduct|ExternalProduct|GroupProduct|ProductCategory|ProductTag|ProductBrand)$/.test(route.type || "");
  const completeCmsSnapshot = route.type === "Page" && route.cmsContent
    ? await optimizeStaticCmsHtml(route.cmsContent, { placeholders: true, eagerImages })
    : "";
  const generatedRouteSnapshot = !completeCmsSnapshot && route.source === "cms"
    ? await optimizeStaticCmsHtml(renderGeneratedRouteSnapshot(route), { placeholders: true, eagerImages })
    : "";
  const routeSnapshot = completeCmsSnapshot || generatedRouteSnapshot;
  // Extract the actual LCP image from the rendered snapshot — the image that already has
  // fetchpriority="high" set by optimizeStaticCmsHtml / selectStaticPriorityImageIndex.
  // The priority image keeps its optimized src, so the preload link can match the
  // rendered <img> exactly.
  const lcpImgMatch = routeSnapshot.match(/<img\b([^>]*\bfetchpriority=(["'])high\2[^>]*)>/i);
  const lcpImgAttrs = lcpImgMatch?.[1] ?? "";
  const heroImageRaw =
    lcpImgAttrs.match(/\bsrc=(["'])([^"']+)\1/i)?.[2]?.trim() ?? "";
  const heroSrcSet = decodeAttributeEntities(
    lcpImgAttrs.match(/\bsrcset=(["'])([^"']+)\1/i)?.[2]?.trim() ?? "",
  );
  const heroSizes = decodeAttributeEntities(
    lcpImgAttrs.match(/\bsizes=(["'])([^"']+)\1/i)?.[2]?.trim() ?? "",
  );
  const heroImage = heroImageRaw;
  const optimizedHeroImage = heroImage;
  const heroImageSrcSet = heroSrcSet && heroSizes
    ? ` imagesrcset="${escapeAttribute(heroSrcSet)}" imagesizes="${escapeAttribute(heroSizes)}"`
    : heroSrcSet
      ? ` imagesrcset="${escapeAttribute(heroSrcSet)}" imagesizes="100vw"`
      : "";
  const heroPreload = heroImage
    ? `\n    <link rel="preload" as="image" href="${escapeAttribute(optimizedHeroImage)}"${heroImageSrcSet} fetchpriority="high" />`
    : "";
  const seoHead = notFoundDocument
    ? renderNotFoundSeoHead(routeChromeConfig.storeName)
    : renderSeoHead(route, routeChromeConfig.storeName, routeChromeConfig.headerControls?.baseCurrency);
  const staticTheme = renderStaticThemeVariables(
    routeChromeConfig.colors,
    routeChromeConfig.brandPalette,
    routeChromeConfig.brandGradientStyle,
    routeChromeConfig.themeMaxWidthPx,
    routeChromeConfig.themeRadiusPx,
  );
  const allHydrationAssetUrls = [
    ...staticPageHydrationUrlsForRoute(route),
    ...staticHydrationUrlsForRoute(route, routeSnapshot),
    staticRouteRegistryAsset,
  ].filter(Boolean);
  const { inlineSeeds, remainingUrls: hydrationAssetUrls } = splitInlineHydrationSeeds(
    allHydrationAssetUrls,
    staticHydrationInlinePayloads,
  );

  // Discover the WP stylesheet immediately while preserving its final cascade position.
  const earlyPreloadHints = [
    staticStyleAsset
      ? `<link rel="preload" as="style" href="${escapeAttribute(staticStyleAsset.href)}" />`
      : "",
    ...(staticStyleAsset?.preloadAssets || []).map(({ href, contentType }) =>
      `<link rel="preload" as="font" type="${escapeAttribute(contentType)}" href="${escapeAttribute(href)}" crossorigin />`
    ),
  ].filter(Boolean).join("\n    ");

  let rendered = template
    .replace(
      '<html lang="en">',
      `<html lang="${route.lang}"${hasInteractiveStaticChrome ? " data-storefront-flagship" : ""}>`,
    )
    .replace(/\s*<title(?:\s[^>]*)?>.*?<\/title>/, "")
    .replace(/\s*<meta name="apple-mobile-web-app-title" content=".*?" \/>/, "")
    .replace(
      /\s*<meta name="description" content=".*?" \/>/,
      `\n    ${seoHead}${heroPreload}${earlyPreloadHints ? `\n    ${earlyPreloadHints}` : ""}`,
    );
  const staticHead = [
    staticStyleAsset
      ? `<link rel="stylesheet" href="${escapeAttribute(staticStyleAsset.href)}" data-wordpress-static-style-source="${escapeAttribute(staticStyleAsset.sourceHash)}" />`
      : "",
    staticStyleAsset?.deferredHref
      ? `<link rel="stylesheet" href="${escapeAttribute(staticStyleAsset.deferredHref)}" media="print" data-wordpress-deferred-style /><noscript><link rel="stylesheet" href="${escapeAttribute(staticStyleAsset.deferredHref)}" /></noscript>`
      : "",
    staticTheme ? `<style data-storefront-static-theme>${staticTheme}</style>` : "",
    `<script type="application/json" id="storefront-static-layout">${serializeStaticLayoutSeed(routeChromeConfig)}</script>`,
    routeChromeConfig.paymentGatewayCache.gateways.length
      ? `<script type="application/json" id="storefront-payment-gateway-cache">${serializePaymentGatewaySeed(routeChromeConfig.paymentGatewayCache)}</script>`
      : "",
    inlineSeeds.length
      ? `<script type="application/json" id="storefront-static-hydration-seeds">${JSON.stringify(inlineSeeds).replaceAll("<", "\\u003c")}</script>`
      : "",
    hydrationAssetUrls.length
      ? `<script type="application/json" id="storefront-static-hydration-assets">${JSON.stringify(hydrationAssetUrls).replaceAll("<", "\\u003c")}</script>`
      : "",
  ].filter(Boolean);
  if (staticSiteIconHref || routeChromeConfig.iconUrl || staticSiteIcons.svg || staticSiteIcons.ico || staticSiteIcons.apple) {
    rendered = stripSiteIconLinks(rendered);
    staticHead.push(...renderSiteIconLinks(staticSiteIconHref || routeChromeConfig.iconUrl, escapeAttribute, staticSiteIcons));
  }
  if (staticHead.length) {
    rendered = rendered.replace("</head>", `    ${staticHead.join("\n    ")}\n  </head>`);
  }
  if (!staticGenerationConfig.sitemapEnabled) {
    rendered = rendered.replace(/\s*<link rel="sitemap"[^>]*\/>/, "");
  }
  if (routeSnapshot) {
    const staticChrome = renderStaticChrome(route);
    const staticFooter = renderStaticFooter(route);
    const homePath = route.lang === defaultLanguage
      ? "/"
      : normalizeLanguageRoutePath("/", route.lang, configuredLanguageCodes);
    const homeLabel = route.lang === "pl" ? "Start" : route.lang === "ja" ? "ホーム" : "Home";
    const staticBreadcrumbs = renderStaticBreadcrumbs(route, homePath, homeLabel);
    const staticHeaderLayout = routeChromeConfig.showAnnouncementBar && routeChromeConfig.promoHtml
      ? "announcement"
      : "standard";
    const prerenderActivationMode = routeSnapshot.includes('data-prerender-video-poster="false"')
      ? "interaction"
      : "idle";
    rendered = stripBootstrapOverlay(
      rendered.replace(
        '<div id="root"></div>',
        `<div id="root"><div data-prerendered-chrome data-static-header-layout="${staticHeaderLayout}" data-recent-orders-enabled="${routeChromeConfig.recentOrders.enabled ? "true" : "false"}" data-recent-orders-count="${routeChromeConfig.recentOrders.itemCount}" data-recent-orders-interval="${routeChromeConfig.recentOrders.intervalSeconds}" data-recent-orders-quiet="${routeChromeConfig.recentOrders.quietSeconds}" data-recent-orders-new-tab="${routeChromeConfig.recentOrders.openLinksInNewTab ? "true" : "false"}">${staticChrome}<main id="prerendered-storefront" aria-label="Storefront content" data-prerender-activation="${prerenderActivationMode}" data-show-code-controls="${routeChromeConfig.headerControls.layout.showCodeControls === false ? "false" : "true"}">${staticBreadcrumbs}<section aria-label="${escapeAttribute(route.title)} content" data-cms-page${generatedRouteSnapshot ? " data-prerendered-cms-snapshot" : ""}><div class="wp-site-blocks entry-content is-layout-flow grid gap-4 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">${routeSnapshot}</div></section></main>${staticFooter}${renderStaticFloatingControls(route)}</div></div>`,
      ),
    );
  }

  function renderGeneratedRouteSnapshot(route) {
    const title = route.title.replace(/\s+(?:[|»·-])\s+(?:FunkyCommerce|Superfunky).*$/i, "").trim() || route.title;
    const typeLabel = String(route.type || "Content")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/\b(?:archive|directory)\b/gi, "")
      .trim();
    const image = route.image?.url
      ? `<figure class="storefront-generated-route__media"><img src="${escapeAttribute(route.image.url)}" alt="${escapeAttribute(route.image.alt || "")}"${route.image.width ? ` width="${route.image.width}"` : ""}${route.image.height ? ` height="${route.image.height}"` : ""}></figure>`
      : "";
    return `<article class="storefront-generated-route" data-generated-route-snapshot data-route-type="${escapeAttribute(route.type || "Content")}">
      <header class="storefront-generated-route__header">
        <span class="storefront-generated-route__type">${escapeAttribute(typeLabel || "Content")}</span>
        <h1>${escapeAttribute(title)}</h1>
        ${route.description ? `<p>${escapeAttribute(route.description)}</p>` : ""}
      </header>
      ${image}
      ${route.type !== "Post" && route.staticContent ? `<div class="storefront-generated-route__content">${route.staticContent}</div>` : ""}
      ${route.type === "Post" && route.cmsContent ? `<div class="storefront-generated-route__content entry-content">${route.cmsContent}</div>` : ""}
    </article>`;
  }
  return injectBuildScripts(rendered, staticGenerationConfig);
}

function renderStaticChrome(route, chromeConfig = staticChromeConfigurationForRoute(route)) {
  const homePath = route.lang === defaultLanguage
    ? "/"
    : normalizeLanguageRoutePath("/", route.lang, configuredLanguageCodes);
  const logoVariant = ["text", "image", "text-image"].includes(chromeConfig.headerLogoVariant)
    ? chromeConfig.headerLogoVariant
    : "text-image";
  const hasBrandText = logoVariant !== "image";
  const logoMedia = logoVariant === "text"
    ? ""
    : chromeConfig.logoUrl
      ? `<img class="storefront-static-brand-logo" src="${escapeAttribute(staticResponsiveImageUrl(chromeConfig.logoUrl))}" alt="${hasBrandText ? "" : escapeAttribute(chromeConfig.storeName)}" decoding="sync" fetchpriority="high" />`
      : `<span class="storefront-static-brand-mark" aria-hidden="true">${
          chromeConfig.iconUrl
            ? `<img src="${escapeAttribute(staticResponsiveImageUrl(chromeConfig.iconUrl))}" alt="" width="40" height="40" decoding="sync" fetchpriority="high" />`
            : staticHeaderIcon("sparkles", "", "sparkles")
        }</span>`;
  const logoText = hasBrandText
    ? `<span><strong class="funky-brand-heading">${escapeAttribute(chromeConfig.storeName)}</strong><small>${escapeAttribute(chromeConfig.tagline)}</small></span>`
    : "";
  const brand = chromeConfig.showHeaderLogo
    ? `<a class="storefront-static-brand group" href="${escapeAttribute(homePath)}"${!hasBrandText && !chromeConfig.logoUrl ? ` aria-label="${escapeAttribute(chromeConfig.storeName)}"` : ""}>${logoMedia}${logoText}</a>`
    : '<span class="storefront-static-brand-placeholder" aria-hidden="true"></span>';
  const homeLabel = route.lang === "pl" ? "Start" : route.lang === "ja" ? "ホーム" : "Home";
  const searchPlaceholder = route.lang === "pl"
    ? "Szukaj produktów, artykułów, osób i tagów…"
    : route.lang === "ja"
      ? "商品、記事、ユーザー、タグを検索…"
      : "Search products, stories, people, and tags…";
  const navigationLabel = route.lang === "pl"
    ? "Główna nawigacja"
    : route.lang === "ja"
      ? "メインナビゲーション"
      : "Primary navigation";
  const hydrationNavigation = staticHydrationNavigationByLanguage.get(route.lang.toLowerCase())?.navigation;
  const routeMenu = staticHeaderMenu(chromeConfig.navigationMenus, route.lang);
  const routeNavigationItems = staticNavigationItems(routeMenu?.menuItems?.nodes);
  const navigationItems = chromeConfig.hideNavigation
    ? []
    : hydrationNavigation?.header?.length
      ? hydrationNavigation.header
      : routeNavigationItems.length
        ? routeNavigationItems
        : chromeConfig.navigationItems.length
          ? chromeConfig.navigationItems
          : [{ label: homeLabel, href: homePath }];
  const mobileNavigationItems = hydrationNavigation?.mobile?.length
    ? hydrationNavigation.mobile
    : navigationItems;
  const navigation = navigationItems
    .map((item, index) => {
      const { label, href, children = [] } = item;
      const submenuId = `storefront-static-submenu-${index}`;
      const submenu = hasInteractiveStaticChrome && children.length
        ? renderStaticSubmenu(item, submenuId, route.path)
        : "";
      const toggle = children.length
        ? hasInteractiveStaticChrome
          ? `<button type="button" class="storefront-static-nav-toggle" data-static-submenu-toggle aria-haspopup="true" aria-expanded="false" aria-controls="${submenuId}" aria-label="Show ${escapeAttribute(label)} links">${staticHeaderIcon("chevron-down", "", "chevron")}</button>`
          : `<span class="storefront-static-nav-toggle">${staticHeaderIcon("chevron-down", "", "chevron")}</span>`
        : "";
      const isActive = staticNavItemMatchesRoute(item, route.path);
      const menuClasses = staticMenuClassNames(item.cssClasses);
      return `<span class="storefront-static-nav-item${isActive ? " is-active" : ""}${menuClasses ? ` ${menuClasses}` : ""}">
        <a ${staticMenuLinkAttributes(item, route.path)}>${escapeAttribute(label)}</a>
        ${toggle}
        ${submenu}
      </span>`;
    })
    .join("");
  const headerControls = chromeConfig.headerControls || DEFAULT_STATIC_HEADER_CONTROLS;
  const showSearch = headerControls.layout.showHeaderSearchIcon !== false
    && headerControls.features.search !== false;
  const searchVariant = headerControls.layout.headerSearchVariant || "full-width";
  const announcement = chromeConfig.showAnnouncementBar && chromeConfig.promoHtml
    ? `<div class="storefront-static-announcement"><div class="storefront-static-announcement-content">${chromeConfig.promoHtml}</div></div>`
    : "";
  const controls = renderStaticHeaderControls(route, chromeConfig, chromeConfig.hideNavigation);
  const parityAttribute = hasInteractiveStaticChrome ? " data-static-react-parity" : "";
  const searchIcon = hasInteractiveStaticChrome ? staticHeaderIcon("search", "", "search") : "";
  const mobileNavigation = hasInteractiveStaticChrome && !chromeConfig.hideNavigation
    ? renderStaticMobileNavigation(
        mobileNavigationItems,
        navigationLabel,
        route.path,
        resolveStaticSpecialPageLinks(route, chromeConfig),
        chromeConfig,
        searchPlaceholder,
      )
    : "";
  const flowClass = chromeConfig.headerSticky ? "" : " storefront-static-header--flow";
  return `<header id="sf-header" class="storefront-static-header storefront-static-header--${chromeConfig.headerArrangement}${flowClass}" data-static-announcement-scroll="${chromeConfig.announcementBarScrollEffect ? "true" : "false"}"${parityAttribute}>
    ${announcement}
    <div class="storefront-static-header-main">
      <div class="storefront-static-header-row">
        ${brand}
        ${showSearch && searchVariant === "full-width"
          ? `<span class="storefront-static-search" aria-hidden="true">${searchIcon}<span>${searchPlaceholder}</span></span>`
          : ""}
        ${controls}
      </div>
      ${chromeConfig.hideNavigation ? "" : `<div class="storefront-static-header-nav-row">
        <nav aria-label="${navigationLabel}">${navigation}</nav>
      </div>`}
    </div>
  </header><div class="storefront-static-header-spacer${chromeConfig.headerSticky ? "" : " storefront-static-header-spacer--flow"}" data-static-header-spacer aria-hidden="true"></div>${mobileNavigation}<script data-static-navigation-runtime>${staticNavigationRuntimeSource}</script>`;
}

function renderStaticSubmenu(item, submenuId, routePath) {
  const children = item.children || [];
  const megaMenu = getMegaMenuConfiguration(item.cssClasses, children.length);
  const panelClasses = [
    "storefront-static-submenu",
    megaMenu ? "storefront-static-submenu--mega" : "",
  ].filter(Boolean).join(" ");
  const style = megaMenu
    ? ` style="--storefront-static-menu-columns:${megaMenu.columns}"`
    : "";
  const content = megaMenu
    ? `<div class="storefront-static-submenu-grid">${children.map((child) =>
        renderStaticSubmenuEntry(child, routePath, true),
      ).join("")}</div>`
    : children.map((child) => renderStaticSubmenuEntry(child, routePath, false)).join("");
  return `<div id="${submenuId}" class="${panelClasses}" role="menu" aria-hidden="true"${megaMenu ? style : ""}>${content}</div>`;
}

function renderStaticSubmenuEntry(item, routePath, column) {
  const children = item.children || [];
  const description = item.description
    ? `<div class="storefront-static-menu-description">${sanitizeCmsHtml(item.description)}</div>`
    : "";
  const nested = children.length
    ? `<div class="storefront-static-submenu-children" role="group">${children
        .map((child) => renderStaticSubmenuEntry(child, routePath, false))
        .join("")}</div>`
    : "";
  return `<div class="storefront-static-submenu-entry${column ? " storefront-static-submenu-column" : ""}">
    <a ${staticMenuLinkAttributes(item, routePath, "menuitem")}>${escapeAttribute(item.label)}</a>
    ${description}
    ${nested}
  </div>`;
}

function renderStaticMobileNavigation(
  items,
  navigationLabel,
  routePath,
  specialPageLinks = [],
  chromeConfig = staticChromeConfig,
  searchPlaceholder = "Search products, stories, people, and tags…",
) {
  const controls = chromeConfig.headerControls || DEFAULT_STATIC_HEADER_CONTROLS;
  const enabled = (layoutValue, featureValue = true) => layoutValue !== false && featureValue !== false;
  const width = ["standard", "wide", "full"].includes(controls.layout.mobileMenuWidth)
    ? controls.layout.mobileMenuWidth
    : "standard";
  const height = controls.layout.mobileMenuHeight === "content" ? "content" : "full";
  const content = items.map((item) => renderStaticMobileNavigationItem(item, routePath, 0)).join("");
  const languageCode = routeLanguageCode(routePath);
  const actions = renderStaticMobileActionLinks(specialPageLinks, chromeConfig, languageCode);
  const mobileSearch = enabled(controls.layout.showHeaderSearchIcon, controls.features.search)
    ? `<span class="storefront-static-mobile-search" aria-hidden="true">${staticHeaderIcon("search", "", "search")}<span>${searchPlaceholder}</span></span>`
    : "";
  const mobileSwitchers = renderStaticMobileSwitchers(languageCode, chromeConfig);
  return `<div class="storefront-static-mobile-backdrop" data-static-mobile-backdrop hidden>
    <aside id="storefront-static-mobile-navigation" class="storefront-static-mobile-drawer storefront-static-mobile-drawer--${width} storefront-static-mobile-drawer--${height}" role="dialog" aria-modal="true" aria-label="${escapeAttribute(navigationLabel)}" tabindex="-1">
      <div class="storefront-static-mobile-heading">
        <strong>${escapeAttribute(navigationLabel)}</strong>
        <button type="button" class="storefront-static-mobile-close" data-static-mobile-close aria-label="Close menu">${staticHeaderIcon("x", "", "x")}</button>
      </div>
      <div class="storefront-static-mobile-content">
        ${mobileSearch}
        ${mobileSwitchers}
        <nav aria-label="${escapeAttribute(navigationLabel)}">${content}</nav>
        ${actions}
      </div>
    </aside>
  </div>`;
}

function renderStaticMobileSwitchers(languageCode, chromeConfig) {
  const controls = chromeConfig.headerControls || DEFAULT_STATIC_HEADER_CONTROLS;
  const enabled = (layoutValue, featureValue = true) => layoutValue !== false && featureValue !== false;
  const languageFlag = { zh: "CN", ko: "KR", sv: "SE" }[languageCode] || languageCode.toUpperCase();
  const language = configuredLanguageCodes.length > 1
    && enabled(controls.layout.showHeaderLanguageSwitcher, controls.features.languages)
    ? `<button type="button" class="storefront-static-mobile-switcher storefront-static-switcher--language" aria-label="Language"><img src="/icons/flags/${escapeAttribute(languageFlag)}.svg" alt="" width="20" height="14" /><b>${escapeAttribute(languageCode.toUpperCase())}</b>${staticHeaderIcon("chevron-down", "", "chevron")}</button>`
    : "";
  const currency = enabled(controls.layout.showHeaderCurrencySwitcher, controls.features.currencies)
    ? `<button type="button" class="storefront-static-mobile-switcher" data-static-control="currency" data-storefront-activate aria-label="Currency"><span>${escapeAttribute(controls.currencySymbol)}</span><b>${escapeAttribute(controls.baseCurrency)}</b>${staticHeaderIcon("chevron-down", "", "chevron")}</button>`
    : "";
  return language || currency
    ? `<div class="storefront-static-mobile-switchers">${language}${currency}</div>`
    : "";
}

function routeLanguageCode(routePath) {
  const firstSegment = String(routePath).split("/").filter(Boolean)[0]?.toLowerCase();
  return configuredLanguageCodes.includes(firstSegment) ? firstSegment : defaultLanguage;
}

function renderStaticMobileNavigationItem(item, routePath, depth) {
  const children = item.children || [];
  const itemId = `storefront-static-mobile-${String(item.id || item.databaseId || item.label).replace(/[^a-z0-9_-]+/gi, "-")}`;
  const initiallyExpanded = isMenuInitiallyExpanded(item.cssClasses);
  const toggle = children.length
    ? `<button type="button" class="storefront-static-mobile-expand" data-static-mobile-expand aria-expanded="${initiallyExpanded ? "true" : "false"}" aria-controls="${escapeAttribute(itemId)}" aria-label="Show ${escapeAttribute(item.label)} links">${staticHeaderIcon("chevron-down", "", "chevron")}</button>`
    : "";
  const description = item.description
    ? `<div class="storefront-static-mobile-description">${sanitizeCmsHtml(item.description)}</div>`
    : "";
  const nested = children.length
    ? `<div id="${escapeAttribute(itemId)}" class="storefront-static-mobile-children"${initiallyExpanded ? "" : " hidden"}>${children
         .map((child) => renderStaticMobileNavigationItem(child, routePath, depth + 1))
         .join("")}</div>`
    : "";
  return `<div class="storefront-static-mobile-item${depth === 0 ? " storefront-static-mobile-item--root" : ""}">
    <span><span class="storefront-static-mobile-link"><a ${staticMenuLinkAttributes(item, routePath)}><span>${escapeAttribute(item.label)}</span></a>${description}</span>${toggle}</span>
    ${nested}
  </div>`;
}

function staticMenuLinkAttributes(item, routePath, role = "") {
  const attributes = [];
  if (role) attributes.push(`role="${role}"`);
  attributes.push(`href="${escapeAttribute(item.href)}"`);
  if (item.title) attributes.push(`title="${escapeAttribute(item.title)}"`);
  if (item.target) attributes.push(`target="${escapeAttribute(item.target)}"`);
  const rel = item.linkRelationship
    || (item.target === "_blank" ? "noopener noreferrer" : "");
  if (rel) attributes.push(`rel="${escapeAttribute(rel)}"`);
  if (staticNavHrefMatchesRoute(item.href, routePath)) {
    attributes.push('class="is-active"');
    attributes.push('aria-current="page"');
  }
  return attributes.join(" ");
}

function staticNavItemMatchesRoute(item, routePath) {
  return staticNavHrefMatchesRoute(item.href, routePath)
    || (item.children || []).some((child) => staticNavItemMatchesRoute(child, routePath));
}

function staticMenuClassNames(cssClasses) {
  return (cssClasses || [])
    .filter((className) => /^[a-z0-9_-]+$/i.test(className))
    .map((className) => `menu-${className}`)
    .join(" ");
}

function renderStaticBreadcrumbs(route, homePath, homeLabel) {
  const isHome = route.path === "/"
    || route.path === normalizeLanguageRoutePath("/", route.lang, configuredLanguageCodes);
  if (!hasInteractiveStaticChrome || !staticChromeConfig.showBreadcrumbs || isHome) return "";
  const currentLabel = route.title.replace(/\s+(?:[|»·-])\s+(?:FunkyCommerce|Superfunky).*$/i, "").trim() || route.title;
  const breadcrumbItems = Array.isArray(route.breadcrumbs) && route.breadcrumbs.length > 1
    ? route.breadcrumbs.map((breadcrumb, index, items) => ({
        label: breadcrumb.name,
        href: index === items.length - 1 ? "" : safeStaticHref(breadcrumb.url),
      }))
    : [
        { label: homeLabel, href: homePath },
        { label: currentLabel, href: "" },
      ];
  return `<nav class="storefront-static-breadcrumbs" aria-label="Breadcrumb">
    ${breadcrumbItems.map((item, index) => {
      const separator = index ? '<span aria-hidden="true">/</span>' : "";
      const crumb = item.href
        ? `<a href="${escapeAttribute(item.href)}">${escapeAttribute(item.label)}</a>`
        : `<span aria-current="page">${escapeAttribute(item.label)}</span>`;
      return `${separator}${crumb}`;
    }).join("")}
  </nav>`;
}

function renderStaticFooter(route, chromeConfig = staticChromeConfigurationForRoute(route)) {
  if (!hasInteractiveStaticChrome) return "";
  const routeMenu = staticFooterMenu(chromeConfig.navigationMenus, route.lang);
  const routeFooterItems = staticFooterItems(routeMenu?.menuItems?.nodes);
  const footerItems = routeFooterItems.length
    ? routeFooterItems
    : chromeConfig.navigationItems.slice(0, 4);
  if (!footerItems.length) {
    footerItems.push({
      id: "home",
      label: route.lang === "pl" ? "Start" : route.lang === "ja" ? "ホーム" : "Home",
      href: normalizeLanguageRoutePath("/", route.lang, configuredLanguageCodes),
      children: [],
    });
  }
  const columns = footerItems.map((item) => {
    const children = item.children || [];
    return `<div class="storefront-static-footer-column">
      <a class="storefront-static-footer-heading" ${staticMenuLinkAttributes(item, route.path)}>${escapeAttribute(item.label)}</a>
      ${children.length ? `<ul>${children.map((child) => renderStaticFooterLinkItem(child, route.path)).join("")}</ul>` : ""}
    </div>`;
  }).join("");
  return `<footer class="storefront-static-footer" aria-label="Footer links">
    <div class="storefront-static-footer-inner storefront-static-footer-inner--${chromeConfig.footerColumnsLayout}">${columns}</div>
    <div class="storefront-static-footer-meta">© ${new Date().getFullYear()} ${escapeAttribute(chromeConfig.storeName)}</div>
    ${chromeConfig.showThemeCredit && chromeConfig.themeCredit
      ? `<div class="storefront-static-footer-meta">${chromeConfig.themeCredit}</div>`
      : ""}
  </footer>`;
}

function renderStaticFooterLinkItem(item, routePath) {
  const children = item.children || [];
  const nested = children.length
    ? `<ul>${children.map((child) => renderStaticFooterLinkItem(child, routePath)).join("")}</ul>`
    : "";
  return `<li><a ${staticMenuLinkAttributes(item, routePath)}>${escapeAttribute(item.label)}</a>${nested}</li>`;
}

function staticNavHrefMatchesRoute(href, routePath) {
  return matchesStaticNavigationRoute(href, routePath, effectiveSiteUrl);
}

const STATIC_HEADER_ICON_PATHS = {
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  "scan-search": '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="m16 16-1.9-1.9"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  contrast: '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12Z"/>',
  "sun-moon": '<path d="M12 8a2.83 2.83 0 0 0 4 4 4 4 0 1 1-4-4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  bell: '<path d="M10.3 21a2 2 0 0 0 3.4 0"/><path d="M3.3 15.3A1 1 0 0 0 4 17h16a1 1 0 0 0 .7-1.7C19.4 14 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.4 6-2.7 7.3"/>',
  "bell-ring": '<path d="M10.3 21a2 2 0 0 0 3.4 0M4 2C2.8 3.7 2 5.7 2 8M20 2c1.2 1.7 2 3.7 2 6"/><path d="M3.3 15.3A1 1 0 0 0 4 17h16a1 1 0 0 0 .7-1.7C19.4 14 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.4 6-2.7 7.3"/>',
  user: '<path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/>',
  "circle-user": '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M7 20.7c.9-2.8 2.6-4.2 5-4.2s4.1 1.4 5 4.2"/>',
  "user-check": '<path d="m16 11 2 2 4-4M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
  "book-marked": '<path d="M10 2v8l3-3 3 3V2"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  bookmark: '<path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  library: '<path d="m16 6 4 14M12 6v14M8 8v12M4 4v16"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2L5.8 21 7 14.2 2 9.3l6.9-1Z"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v9H5v-9M7.5 8a2.5 2.5 0 1 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 1 1 0 5"/>',
  "shopping-cart": '<circle cx="9" cy="20" r="1"/><circle cx="19" cy="20" r="1"/><path d="M3 4h2l2.7 11.4a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 8H6"/>',
  "shopping-bag": '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  "shopping-basket": '<path d="m15 11-1 9M19 11l-4-7M2 11h20M3.5 11l1.6 7.4A2 2 0 0 0 7 20h10a2 2 0 0 0 1.9-1.6l1.6-7.4M5 11l4-7M9 11l1 9"/>',
  menu: '<path d="M4 12h16M4 6h16M4 18h16"/>',
  "align-justify": '<path d="M3 12h18M3 18h18M3 6h18"/>',
  "panels-top-left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M9 21V9"/>',
  command: '<path d="M18 9a3 3 0 1 0 0-6 3 3 0 0 0-3 3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12Z"/>',
  "message-circle": '<path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/>',
  sparkles: '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  cookie: '<path d="M12 2a10 10 0 1 0 10 10c0-1.1-.9-2-2-2h-1a3 3 0 0 1-3-3V6a4 4 0 0 0-4-4Z"/><circle cx="8.5" cy="8.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="15.5" r=".5" fill="currentColor"/><circle cx="15.5" cy="15.5" r=".5" fill="currentColor"/>',
};

// Same fallback slugs the React header falls back to (`specialPagePaths?.account
// || "/account"`, etc.) when the route registry has no matching entry yet.
const STATIC_SPECIAL_PAGE_FALLBACK_SLUGS = {
  account: "/account",
  checkout: "/checkout",
  "privacy-policy": "/privacy-policy",
  "reading-list": "/reading-list",
  terms: "/terms",
  wishlist: "/wishlist",
};

// Mirrors the `header.account` / `header.reading_list` / `header.wishlist`
// translation keys in packages/ui/src/locale/{en,pl,ja}.json — the only
// languages this static shell hardcodes strings for elsewhere (see
// `homeLabel`/`navigationLabel` above); other languages fall back to English
// exactly like those existing labels.
const STATIC_SPECIAL_PAGE_LABELS = {
  account: { en: "Account", pl: "Konto", ja: "アカウント" },
  "reading-list": { en: "Reading list", pl: "Czytelnia", ja: "リーディングリスト" },
  wishlist: { en: "Wishlist", pl: "Lista życzeń", ja: "ウィッシュリスト" },
};

function staticSpecialPageLabel(key, languageCode) {
  const labels = STATIC_SPECIAL_PAGE_LABELS[key];
  return labels[languageCode] || labels.en;
}

// Resolves the authoritative path for a configured special page (account,
// reading list, wishlist, ...) from the build-time route registry entries —
// the same entries (and the same resolution order: exact language, then
// English, then any match, then fallback) the React header resolves at
// runtime via `useStorefrontPath`/`resolveStorefrontPath`. Falls back to a
// guessed slug only when the page truly isn't in the registry yet.
function resolveStaticSpecialPagePath(key, languageCode) {
  const fallback = normalizeLanguageRoutePath(
    STATIC_SPECIAL_PAGE_FALLBACK_SLUGS[key],
    languageCode,
    configuredLanguageCodes,
  );
  return resolveStaticRouteRegistryPath(staticRouteRegistryEntries, key, languageCode, fallback);
}

// Builds the ordered list of special-page header links (account, reading
// list, wishlist) shared by the desktop header controls and the mobile
// drawer's action section, so both stay in lockstep with each other and with
// the React header — same order, same enabled/disabled flags, same
// authoritative paths. Deliberately excludes personalized state (reading
// list/wishlist counts, sync-error indicators, auth-gated variants): those
// only exist once React has hydrated with real user data.
function resolveStaticSpecialPageLinks(route, chromeConfig = staticChromeConfig) {
  const controls = chromeConfig.headerControls || DEFAULT_STATIC_HEADER_CONTROLS;
  const enabled = (layoutValue, featureValue = true) => layoutValue !== false && featureValue !== false;
  const links = [];
  if (enabled(controls.layout.showHeaderAccountLink, controls.features.account)) {
    links.push({
      role: "account",
      href: resolveStaticSpecialPagePath("account", route.lang),
      icon: controls.icons.account,
      media: controls.media.account,
      fallbackIcon: "user",
      label: staticSpecialPageLabel("account", route.lang),
    });
  }
  if (enabled(controls.layout.showHeaderReadingListLink, controls.features.readingList)) {
    links.push({
      role: "reading-list",
      href: resolveStaticSpecialPagePath("reading-list", route.lang),
      icon: controls.icons.readingList,
      media: controls.media.readingList,
      fallbackIcon: "book-marked",
      label: staticSpecialPageLabel("reading-list", route.lang),
    });
  }
  if (enabled(controls.layout.showHeaderWishlistLink, controls.features.wishlist)) {
    links.push({
      role: "wishlist",
      href: resolveStaticSpecialPagePath("wishlist", route.lang),
      icon: controls.icons.wishlist,
      media: controls.media.wishlist,
      fallbackIcon: "heart",
      label: staticSpecialPageLabel("wishlist", route.lang),
    });
  }
  return links;
}

function renderStaticMobileActionLinks(specialPageLinks, chromeConfig = staticChromeConfig, languageCode = defaultLanguage) {
  const controls = chromeConfig.headerControls || DEFAULT_STATIC_HEADER_CONTROLS;
  const links = [...specialPageLinks];
  if (controls.layout.showHeaderCartIcon !== false && controls.features.cart !== false) {
    links.push({
      role: "cart",
      icon: controls.icons.cart,
      media: controls.media.cart,
      fallbackIcon: "shopping-cart",
      label: { pl: "Koszyk", ja: "カート" }[languageCode] || "Cart",
    });
  }
  if (!links.length) return "";
  const items = links.map((link) => link.href
    ? `<a class="storefront-static-mobile-action" data-static-control="${escapeAttribute(link.role)}" data-storefront-control="${escapeAttribute(link.role)}" href="${escapeAttribute(link.href)}">${staticHeaderIcon(link.icon, link.media, link.fallbackIcon)}<span>${escapeAttribute(link.label)}</span></a>`
    : `<button type="button" class="storefront-static-mobile-action" data-static-control="${escapeAttribute(link.role)}" data-storefront-control="${escapeAttribute(link.role)}" data-storefront-activate>${staticHeaderIcon(link.icon, link.media, link.fallbackIcon)}<span>${escapeAttribute(link.label)}</span></button>`).join("");
  return `<div class="storefront-static-mobile-actions">${items}</div>`;
}

function renderStaticHeaderControls(route, chromeConfig = staticChromeConfig, hideNavigation = false) {
  const controls = chromeConfig.headerControls || DEFAULT_STATIC_HEADER_CONTROLS;
  const enabled = (layoutValue, featureValue = true) => layoutValue !== false && featureValue !== false;
  const languageCode = route.lang.toLowerCase();
  const languageFlag = { zh: "CN", ko: "KR", sv: "SE" }[languageCode] || languageCode.toUpperCase();
  const items = [];

  if (
    enabled(controls.layout.showHeaderSearchIcon, controls.features.search)
    && ["expandable", "overlay"].includes(controls.layout.headerSearchVariant)
  ) {
    items.push(staticHeaderControl("search", controls.icons.search, controls.media.search, "search", true));
  }
  if (
    configuredLanguageCodes.length > 1
    && enabled(controls.layout.showHeaderLanguageSwitcher, controls.features.languages)
  ) {
    const content = `
      <img src="/icons/flags/${escapeAttribute(languageFlag)}.svg" alt="" width="20" height="14" />
      <b>${escapeAttribute(languageCode.toUpperCase())}</b>
      ${staticHeaderIcon("chevron-down", "", "chevron")}`;
    items.push(hasInteractiveStaticChrome
      ? `<button type="button" class="storefront-static-switcher storefront-static-switcher--language" aria-label="Language">${content}</button>`
      : `<span class="storefront-static-switcher storefront-static-switcher--language">${content}</span>`);
  }
  if (enabled(controls.layout.showHeaderCurrencySwitcher, controls.features.currencies)) {
    const content = `
      <span>${escapeAttribute(controls.currencySymbol)}</span>
      <b>${escapeAttribute(controls.baseCurrency)}</b>
      ${staticHeaderIcon("chevron-down", "", "chevron")}`;
    items.push(hasInteractiveStaticChrome
      ? `<button type="button" class="storefront-static-switcher" data-static-control="currency" data-storefront-activate aria-label="Currency">${content}</button>`
      : `<span class="storefront-static-switcher">${content}</span>`);
  }

  if (controls.assistant?.enabled === true && controls.assistant.showHeader === true) {
    items.push(staticHeaderControl("assistant", controls.icons.assistant, controls.media.assistant, "sparkles"));
  }
  items.push('<span class="storefront-static-control-divider storefront-static-desktop-control"></span>');
  if (controls.layout.showHeaderDarkModeToggle !== false) {
    items.push(staticHeaderControl("theme", controls.icons.theme, controls.media.theme, "moon"));
  }
  if (controls.features.push !== false) {
    items.push(staticHeaderControl("push", "bell", "", "bell", false, false, "", false));
  }
  for (const link of resolveStaticSpecialPageLinks(route, chromeConfig)) {
    items.push(staticHeaderControl(link.role, link.icon, link.media, link.fallbackIcon, true, false, link.href));
  }
  if (enabled(controls.layout.showHeaderCartIcon, controls.features.cart)) {
    items.push(staticHeaderControl("cart", controls.icons.cart, controls.media.cart, "shopping-cart"));
  }
  if (!hideNavigation) {
    items.push(staticHeaderControl("menu", controls.icons.menu, controls.media.menu, "menu", false, true));
  }

  const hidden = hasInteractiveStaticChrome ? "" : ' aria-hidden="true"';
  return `<span class="storefront-static-controls"${hidden}>${items.join("")}</span>`;
}

function renderStaticFloatingControls(route, chromeConfig = staticChromeConfigurationForRoute(route)) {
  if (!hasInteractiveStaticChrome) return "";
  const controls = chromeConfig.headerControls || DEFAULT_STATIC_HEADER_CONTROLS;
  const assistant = controls.assistant?.enabled === true && controls.assistant.showFixed === true
    ? `<aside class="sf-ai-assistant-launcher fixed bottom-5 right-5 z-[70] flex max-w-[calc(100vw-1rem)] flex-col items-end gap-3">
        <button type="button" class="inline-flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-brand-gradient text-white shadow-glow transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-soft-lg pointer-events-auto translate-y-0 scale-100 opacity-100" data-static-control="assistant-fixed" data-storefront-control="assistant-fixed" data-storefront-activate aria-label="${escapeAttribute(controls.assistant.launcherLabel)}">
          ${staticHeaderIcon(controls.icons.assistant, controls.media.assistant, "command")}
        </button>
      </aside>`
    : "";
  const privacyPath = resolveStaticSpecialPagePath("privacy-policy", route.lang);
  const cookieBanner = `<div data-static-cookie-banner role="region" aria-label="Cookie consent" class="sf-cookie-consent funky-cookie-consent-banner fixed inset-x-4 bottom-4 z-40 grid gap-3 rounded-2xl border border-zinc-200/80 bg-white/95 p-5 shadow-soft-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 sm:inset-x-auto sm:bottom-5 sm:left-5 sm:max-w-sm">
      <div class="flex items-start gap-3">
        <span class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-gradient text-white shadow-soft">${staticHeaderIcon("cookie", "", "cookie")}</span>
        <div class="grid gap-1">
          <strong class="font-display text-base text-zinc-900 dark:text-zinc-100">Cookie consent</strong>
          <p class="m-0 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">${escapeAttribute(chromeConfig.storeName)} uses cookies for site functionality, analytics, and advertising. Learn more in our <a href="${escapeAttribute(privacyPath)}#cookies" class="font-medium text-brand-600 underline dark:text-brand-400">Cookies Policy</a>.</p>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <button type="button" data-static-control="cookie-settings-banner" data-storefront-control="cookie-settings-banner" data-storefront-activate class="rounded-full border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">Settings</button>
        <button type="button" data-static-control="cookie-accept-all" data-storefront-control="cookie-accept-all" data-storefront-activate class="rounded-full bg-brand-gradient px-4 py-2 text-xs font-semibold text-white shadow-glow">Accept all</button>
      </div>
    </div>`;
  const cookieSettings = `<button type="button" data-static-cookie-settings data-static-control="cookie-settings" data-storefront-control="cookie-settings" data-storefront-activate aria-label="Cookie settings" title="Cookie settings" class="fixed bottom-5 left-5 z-40 h-11 w-11 place-items-center rounded-full bg-brand-gradient text-white shadow-glow">${staticHeaderIcon("cookie", "", "cookie")}</button>`;
  return `${assistant}${cookieBanner}${cookieSettings}`;
}

function staticHeaderControl(role, iconName, mediaUrl, fallback, desktopOnly = false, mobileOnly = false, href = "", actionable = true) {
  const classes = [
    "storefront-static-control",
    desktopOnly ? "storefront-static-desktop-control" : "",
    mobileOnly ? "storefront-static-mobile-control" : "",
  ].filter(Boolean).join(" ");
  if (!hasInteractiveStaticChrome) {
    return `<span class="${classes}" data-static-control="${escapeAttribute(role)}">${staticHeaderIcon(iconName, mediaUrl, fallback)}</span>`;
  }
  const attributes = `class="${classes}" data-static-control="${escapeAttribute(role)}" data-storefront-control="${escapeAttribute(role)}" aria-label="${escapeAttribute(role.replaceAll("-", " "))}"`;
  if (href) {
    return `<a ${attributes} href="${escapeAttribute(href)}">${staticHeaderIcon(iconName, mediaUrl, fallback)}</a>`;
  }
  if (!actionable) {
    return `<span class="${classes}" data-static-control="${escapeAttribute(role)}" aria-hidden="true">${staticHeaderIcon(iconName, mediaUrl, fallback)}</span>`;
  }
  if (role === "theme") {
    return `<button type="button" ${attributes} data-static-theme-toggle aria-pressed="false">${staticHeaderIcon(iconName, mediaUrl, fallback)}</button>`;
  }
  if (role === "menu") {
    return `<button type="button" ${attributes} data-static-mobile-toggle aria-expanded="false" aria-controls="storefront-static-mobile-navigation">${staticHeaderIcon(iconName, mediaUrl, fallback)}</button>`;
  }
  return `<button type="button" ${attributes} data-storefront-activate>${staticHeaderIcon(iconName, mediaUrl, fallback)}</button>`;
}

function staticHeaderIcon(iconName, mediaUrl, fallback) {
  const safeMediaUrl = safeStaticMediaUrl(mediaUrl);
  if (safeMediaUrl) {
    const fallbackIcon = staticHeaderSvg(iconName, fallback);
    return `<span class="storefront-static-icon-media">${fallbackIcon}<img data-static-icon-media src="${escapeAttribute(safeMediaUrl)}" alt="" width="18" height="18" decoding="sync" fetchpriority="high" /></span>`;
  }
  return staticHeaderSvg(iconName, fallback);
}

function staticHeaderSvg(iconName, fallback) {
  const icon = STATIC_HEADER_ICON_PATHS[iconName] || STATIC_HEADER_ICON_PATHS[fallback];
  if (fallback === "chevron") {
    return '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  }
  return `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
}

function staticNavigationItems(items) {
  if (!Array.isArray(items)) return [];
  return mapMenuItems(items, (value) => canonicalLanguageRootPath(safeStaticHref(value), configuredLanguageCodes)).slice(0, 12);
}

function staticHeaderMenu(menus, languageCode) {
  if (!Array.isArray(menus)) return null;
  return menus
    .map((menu, index) => ({
      menu,
      index,
      score: scoreStaticHeaderMenu(menu, languageCode),
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .find(({ menu }) => Array.isArray(menu?.menuItems?.nodes) && menu.menuItems.nodes.length)
    ?.menu || null;
}

function staticFooterItems(items) {
  if (!Array.isArray(items)) return [];
  return mapMenuItems(items, (value) => canonicalLanguageRootPath(safeStaticHref(value), configuredLanguageCodes)).slice(0, 8);
}

function staticFooterMenu(menus, languageCode) {
  if (!Array.isArray(menus)) return null;
  return menus
    .map((menu, index) => ({
      menu,
      index,
      score: scoreStaticFooterMenu(menu, languageCode),
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .find(({ menu }) => Array.isArray(menu?.menuItems?.nodes) && menu.menuItems.nodes.length)
    ?.menu || null;
}

function scoreStaticFooterMenu(menu, languageCode) {
  const assignedLocations = new Set([
    ...(menu?.locations || []),
    ...(menu?.menuItems?.nodes?.flatMap((item) => item?.locations || []) || []),
  ]);
  const language = String(languageCode || "").toUpperCase();
  const searchableName = `${menu?.name || ""} ${menu?.slug || ""}`.toUpperCase();
  if (assignedLocations.has(`FOOTER___${language}`)) return 130;
  if (assignedLocations.has("FOOTER")) return 120;
  if ([...assignedLocations].some((location) => location.startsWith("FOOTER___"))) return 110;
  if (searchableName.includes("FOOTER")) return 105;
  const hintScore = ["footer", "bottom", "legal", "links", "support", "help"]
    .reduce((score, hint) => score + (searchableName.includes(hint.toUpperCase()) ? 1 : 0), 0);
  if (hintScore) return 104 + hintScore;
  return 0;
}

function scoreStaticHeaderMenu(menu, languageCode) {
  const assignedLocations = new Set([
    ...(menu?.locations || []),
    ...(menu?.menuItems?.nodes?.flatMap((item) => item?.locations || []) || []),
  ]);
  const language = String(languageCode || "").toUpperCase();
  const searchableName = `${menu?.name || ""} ${menu?.slug || ""}`.toUpperCase();
  if (assignedLocations.has(`HEADER___${language}`)) return 130;
  if (assignedLocations.has("HEADER")) return 120;
  if ([...assignedLocations].some((location) => location.startsWith("HEADER___"))) return 110;
  if (searchableName.includes("HEADER")) return 105;
  const hintScore = ["header", "main", "primary", "desktop", "top", "navigation", "nav"]
    .reduce((score, hint) => score + (searchableName.includes(hint.toUpperCase()) ? 1 : 0), 0);
  if (hintScore) return 104 + hintScore;
  if (!assignedLocations.size) return 3 + (menu?.menuItems?.nodes?.length || 0);
  return 1;
}

function safeStaticHref(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const href = value.trim();
  if (href.startsWith("/") || href.startsWith("#")) return href;
  try {
    const url = new URL(href);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    if (graphqlEndpoint && url.origin === new URL(graphqlEndpoint).origin) {
      const upload = storefrontProxiedMediaUrl(href, {
        backendOrigin: url.origin,
        backendBasePath: new URL(backendBaseUrl).pathname.replace(/\/+$/, ""),
        baseUrl: backendBaseUrl,
        includeAllUploads: true,
      });
      if (upload) return upload;
      return `${url.pathname}${url.search}${url.hash}`;
    }
    return url.href;
  } catch {
    return "";
  }
}

function staticText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function safeStaticCssLength(value) {
  return /^(?:\d+(?:\.\d+)?)(?:px|rem|vh|svh|dvh)$/i.test(value) ? value : "";
}

function safeStaticMediaUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value);
    if (url.protocol === "http:" && /(?:^|\.)superfunky\.pro$/i.test(url.hostname)) {
      url.protocol = "https:";
    }
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

function staticResponsiveImageUrl(value) {
  const source = safeStaticMediaUrl(value);
  if (!source || !effectiveSiteUrl) return source;
  const storefrontHostname = new URL(effectiveSiteUrl).hostname;
  if (!/(?:^|\.)superfunky\.pro$|\.netlify\.app$/i.test(storefrontHostname)) return source;
  const mediaUrl = new URL(source);
  if (
    !/^(?:v[0-9]+|dev|blog|shop|sample)\.superfunky\.pro$/i.test(mediaUrl.hostname)
    || !mediaUrl.pathname.startsWith("/wp-content/uploads/")
    || !/\.(?:avif|jpe?g|png|webp)$/i.test(mediaUrl.pathname)
  ) return mediaUrl.toString();
  const parameters = new URLSearchParams({ url: mediaUrl.toString(), w: "1280", q: "75" });
  return `/.netlify/images?${parameters.toString()}`;
}

function staticChromeConfigurationForRoute(route) {
  const seed = staticHydrationNavigationByLanguage.get(route.lang.toLowerCase());
  const navigation = seed?.navigation;
  const configuration = navigation?.storefrontConfig;
  if (!configuration) return staticChromeConfig;

  const layout = configuration.layout || {};
  const features = configuration.features || {};
  const branding = configuration.branding || {};
  const assistant = seed.assistant || {};
  const baseCurrency = typeof configuration.baseCurrency === "string" && configuration.baseCurrency.trim()
    ? configuration.baseCurrency.trim().toUpperCase()
    : staticChromeConfig.headerControls.baseCurrency;
  const selectedCurrency = Array.isArray(configuration.currencies)
    ? configuration.currencies.find((currency) => currency?.code?.toUpperCase() === baseCurrency)
    : null;
  return {
    ...staticChromeConfig,
    storeName: typeof branding.storeName === "string" && branding.storeName.trim()
      ? branding.storeName.trim()
      : staticChromeConfig.storeName,
    tagline: typeof branding.tagline === "string" && branding.tagline.trim()
      ? branding.tagline.trim()
      : staticChromeConfig.tagline,
    logoUrl: safeStaticMediaUrl(branding.logoUrl),
    iconUrl: safeStaticMediaUrl(branding.iconUrl),
    promoHtml: typeof branding.promoHtml === "string"
      ? sanitizeCmsHtml(branding.promoHtml)
      : staticChromeConfig.promoHtml,
    showAnnouncementBar: layout.showAnnouncementBar !== false && features.promo !== false,
    announcementBarScrollEffect: layout.announcementBarScrollEffect !== false,
    themeMaxWidthPx: Number.isInteger(layout.themeMaxWidthPx)
      ? layout.themeMaxWidthPx
      : staticChromeConfig.themeMaxWidthPx,
    themeRadiusPx: Number.isInteger(layout.themeRadiusPx)
      ? layout.themeRadiusPx
      : staticChromeConfig.themeRadiusPx,
    headerSticky: layout.headerSticky !== false,
    headerLogoVariant: ["text", "image", "text-image"].includes(layout.headerLogoVariant)
      ? layout.headerLogoVariant
      : staticChromeConfig.headerLogoVariant,
    headerArrangement: ["classic", "single-row", "centered", "island"].includes(layout.headerArrangement)
      ? layout.headerArrangement
      : staticChromeConfig.headerArrangement,
    showHeaderLogo: layout.showHeaderLogo !== false,
    hideNavigation: configuration.checkout?.distractionFree === true
      && staticNavHrefMatchesRoute(resolveStaticSpecialPagePath("checkout", route.lang), route.path),
    navigationItems: navigation.header?.length ? navigation.header : staticChromeConfig.navigationItems,
    headerControls: {
      ...staticChromeConfig.headerControls,
      baseCurrency,
      currencySymbol: typeof selectedCurrency?.symbol === "string" && selectedCurrency.symbol.trim()
        ? selectedCurrency.symbol.trim()
        : baseCurrency,
      features: {
        ...staticChromeConfig.headerControls.features,
        ...features,
      },
      layout: {
        ...staticChromeConfig.headerControls.layout,
        ...layout,
      },
      assistant: {
        ...staticChromeConfig.headerControls.assistant,
        enabled: assistant.enabled === true,
        showHeader: assistant.showHeader === true || assistant.placement === "header",
        showFixed: assistant.showFixed === true || assistant.placement === "fixed",
        launcherLabel: typeof assistant.launcherLabel === "string" && assistant.launcherLabel.trim()
          ? assistant.launcherLabel.trim()
          : staticChromeConfig.headerControls.assistant.launcherLabel,
      },
      icons: {
        ...staticChromeConfig.headerControls.icons,
        ...configuration.headerIcons,
      },
      media: {
        ...staticChromeConfig.headerControls.media,
        ...configuration.headerIconMedia,
      },
    },
  };
}

function boundedStaticCss(value, label, maxLength) {
  if (value == null) return "";
  if (typeof value !== "string") throw new Error(`${label} must be a string`);
  if (Buffer.byteLength(value, "utf8") > maxLength) {
    throw new Error(`${label} exceeds the ${maxLength} byte build limit`);
  }
  return value;
}

function serializeStaticLayoutSeed(config) {
  return JSON.stringify({
    brandPalette: config.brandPalette,
    brandGradientStyle: config.brandGradientStyle,
    themeMaxWidthPx: config.themeMaxWidthPx,
    themeRadiusPx: config.themeRadiusPx,
  }).replaceAll("<", "\\u003c");
}

function serializePaymentGatewaySeed(cache) {
  return JSON.stringify(cache).replaceAll("<", "\\u003c");
}

async function buildStaticStyleAsset(styles) {
  if (!graphqlEndpoint) return null;
  if (graphqlTransportFailure) {
    throw new Error(
      `GraphQL backend circuit is open after ${graphqlTransportFailure.operationLabel} timed out.`,
      { cause: graphqlTransportFailure.error },
    );
  }
  const stylesheets = sanitizeWordPressStylesheetUrls(styles.stylesheets, graphqlEndpoint);
  const sourceHash = staticStyleSourceHash({
    fontFaceStyles: styles.fontFaceStyles,
    globalStyles: styles.globalStyles,
    stylesheets,
    customCss: styles.customCss,
  });
  const prefixSections = [
    sanitizeWordPressFontFaces(styles.fontFaceStyles),
    sanitizeWordPressGlobalStyles(styles.globalStyles),
  ];
  for (const stylesheetUrl of stylesheets) {
    prefixSections.push(await fetchStaticStylesheet(stylesheetUrl));
  }
  return writeStaticWordPressStyleAssets({
    prefixSections,
    suffixSections: [
    WORDPRESS_BLOCK_COMPATIBILITY_CSS,
    createWordPressElementTypographyCss(styles.globalStyles),
    ],
    customCss: styles.customCss,
    outputDirectory,
    sourceHash,
  });
}

const staticHydrationInlinePayloads = new Map();

async function writeStaticHydrationAsset(label, entries, generatedAt) {
  if (!entries.length) return null;
  const payload = {
    schemaVersion: 1,
    shellVersion: process.env.STOREFRONT_ARTIFACT_SHELL_VERSION
      || process.env.COMMIT_REF
      || process.env.DEPLOY_ID
      || "static-build",
    contentRevision: 0,
    generatedAt,
    expiresAt: new Date(Date.parse(generatedAt) + STATIC_HYDRATION_TTL_MS).toISOString(),
    entries,
  };
  const serialized = JSON.stringify(payload);
  const contentHash = createHash("sha256").update(serialized).digest("hex").slice(0, 16);
  const filename = `storefront-hydration-${label}-${contentHash}.json`;
  await mkdir(resolve(outputDirectory, "assets"), { recursive: true });
  await writeFile(resolve(outputDirectory, "assets", filename), serialized);
  staticHydrationInlinePayloads.set(`/assets/${filename}`, serialized);
  return `/assets/${filename}`;
}

async function stampServiceWorkerVersion(generatedAt) {
  const serviceWorkerPath = resolve(outputDirectory, "sw.js");
  const source = await readFile(serviceWorkerPath, "utf8");
  const token = "__FUNKYCOMMERCE_BUILD_VERSION__";
  if (!source.includes(token)) {
    throw new Error("Service worker build-version token is missing");
  }
  const deploymentVersion = createHash("sha256")
    .update(`${process.env.COMMIT_REF || ""}:${process.env.DEPLOY_ID || ""}:${generatedAt}`)
    .digest("hex")
    .slice(0, 16);
  await writeFile(serviceWorkerPath, source.replaceAll(token, deploymentVersion));
}

async function writeStaticPageHydrationAsset(route, generatedAt) {
  const pageUri = route.path === "/" ? "/" : `${route.path.replace(/\/+$/, "")}/`;
  const configuredLanguageKey = configuredLanguageCodes.join(",");
  return writeStaticHydrationAsset(
    `page-${route.lang}-${route.cmsPage.databaseId}`,
    [
      {
        cacheKey: `page:${pageUri}`,
        value: route.cmsPage,
        dependencies: [`page:${route.cmsPage.databaseId}`, `translation:${route.lang}`],
      },
      {
        cacheKey: `content-page-by-uri:v1:${pageUri}`,
        value: route.cmsPage,
        dependencies: [`page:${route.cmsPage.databaseId}`, `translation:${route.lang}`],
      },
      {
        cacheKey: `content-node:v3:${pageUri}`,
        value: { type: "Page" },
        dependencies: [`page:${route.cmsPage.databaseId}`],
      },
      ...(route.cmsPage.isFrontPage || route.path === "/" || route.path === `/${route.lang}`
        ? [{
            cacheKey: `home-page:v1:${route.lang}:${configuredLanguageKey}`,
            value: route.cmsPage,
            dependencies: [`page:${route.cmsPage.databaseId}`, `translation:${route.lang}`],
          }]
        : []),
    ],
    generatedAt,
  );
}

async function buildStaticPageHydrationAssets(routes, generatedAt) {
  const assets = new Map();
  await Promise.all(routes.map(async (route) => {
    if (!route.cmsPage) return;
    const asset = await writeStaticPageHydrationAsset(route, generatedAt);
    if (asset) {
      assets.set(route.path, asset);
      assets.set(`id:${route.cmsPage.databaseId}`, asset);
    }
  }));
  return assets;
}

async function buildStaticContentHydrationAssets(routes, languages, generatedAt) {
  if (!graphqlEndpoint) return new Map();
  // Public product, post and taxonomy routes can use seeds in either delivery mode.
  const writeHydrationAssets = (route) => route.type !== "User" || artifactConfig.delivery === "static-first";
  if (typeof globalThis.DOMParser === "undefined") {
    const { JSDOM } = await import("jsdom");
    globalThis.DOMParser = new JSDOM("").window.DOMParser;
  }
  const [
    { getProductArchive, getProductByUriOrSlug },
    { getPostByUri },
    { getPostTaxonomyArchive },
    { getAuthorArchive },
  ] = await Promise.all([
    import("../src/lib/commerce.ts"),
    import("../src/lib/posts.ts"),
    import("../src/lib/postArchives.ts"),
    import("../src/lib/authors.ts"),
  ]);
  const productTypes = new Set(["Product", "SimpleProduct", "VariableProduct", "ExternalProduct", "GroupProduct"]);
  const productTaxonomies = new Map([
    ["ProductCategory", "category"],
    ["ProductTag", "tag"],
    ["ProductBrand", "brand"],
  ]);
  const postTaxonomies = new Map([
    ["Category", "category"],
    ["Tag", "tag"],
  ]);
  const languageMap = new Map(
    languages.map(({ routeCode, backendCode }) => [routeCode.toLowerCase(), backendCode]),
  );
  const eligibleRoutes = routes.filter(({ source, type }) =>
    source === "cms"
    && (
      type === "Post"
      || type === "User"
      || productTypes.has(type)
      || productTaxonomies.has(type)
      || postTaxonomies.has(type)
    ));
  const assets = new Map();
  const failureBudget = createSeedFailureBudget(3);
  const archiveFailureBudget = createSeedFailureBudget(3, console.warn, "archive");

  const seedRoute = async (route) => {
    if (shouldSkipOptionalRouteSeed(
      failureBudget.stopped,
      archiveFailureBudget.stopped,
      productTaxonomies.has(route.type) || postTaxonomies.has(route.type),
    )) return;
    const languageCode = route.lang.toLowerCase();
    const backendLanguageCode = languageMap.get(languageCode) || languageCode.toUpperCase();
    const routeUri = route.path === "/" ? "/" : `${route.path.replace(/\/+$/, "")}/`;
    let cacheKey = "";
    let value = null;
    let seeded = false;
    try {
      if (productTypes.has(route.type)) {
        const identifier = productRouteIdentifier(route.path);
        cacheKey = `product:${identifier}`;
        value = await getProductByUriOrSlug(identifier, languageCode);
      } else if (route.type === "Post") {
        const postUri = backendPostUriFromStorefrontPath(route.path);
        cacheKey = `post:${postUri}`;
        value = await getPostByUri(postUri);
      } else if (productTaxonomies.has(route.type)) {
        const taxonomy = productTaxonomies.get(route.type);
        const identifier = resolveTaxonomyArchiveIdentifier(route.path);
        cacheKey = `product-${taxonomy}:v3:${identifier.idType}:${identifier.identifier}:${languageCode}`;
        value = await getProductArchive(
          taxonomy,
          identifier.identifier,
          identifier.idType,
          languageCode,
          backendLanguageCode,
          configuredLanguageCodes,
          route.storeApiTerm,
        );
      } else if (postTaxonomies.has(route.type)) {
        const taxonomy = postTaxonomies.get(route.type);
        const identifier = resolvePostTaxonomyArchiveIdentifier(route.path, taxonomy);
        cacheKey = postTaxonomyArchiveCacheKey(taxonomy, identifier, languageCode);
        value = await getPostTaxonomyArchive(taxonomy, identifier.identifier, identifier.idType, languageCode);
      } else if (route.type === "User") {
        const slug = route.path.split("/").filter(Boolean).at(-1) || "";
        cacheKey = `author:v3:${slug}:${languageCode}:${backendLanguageCode}:${configuredLanguageCodes.join(",")}`;
        value = await getAuthorArchive(slug, backendLanguageCode, languageCode, configuredLanguageCodes);
      }
      if (value?.enrichmentIncomplete) {
        console.warn(`[hydration] Skipping incomplete archive seed for ${route.path}; runtime loading remains enabled.`);
        archiveFailureBudget.failure();
        return;
      }
      if (cacheKey && value) {
        route.structuredSource = value;
        if (route.type !== "Post") route.staticContent = renderStaticSeedContent(route.type, value);
        if (writeHydrationAssets(route)) {
          const routeHash = createHash("sha256").update(`${route.type}:${route.path}`).digest("hex").slice(0, 12);
          const asset = await writeStaticHydrationAsset(
            `route-${languageCode}-${routeHash}`,
            [{
              cacheKey,
              value,
              dependencies: [`route:${route.path}`, `translation:${languageCode}`],
            }, ...((postTaxonomies.has(route.type) || productTaxonomies.has(route.type) || productTypes.has(route.type)) ? [{
              cacheKey: `content-node:v3:${routeUri}`,
              value: { type: productTypes.has(route.type) ? "Product" : route.type },
              dependencies: [`route:${route.path}`, `translation:${languageCode}`],
            }] : [])],
            generatedAt,
          );
          if (asset) assets.set(route.path, asset);
        }
        seeded = true;
      }
    } catch (error) {
      if (isBackendTimeoutError(error)) {
        console.warn(`[hydration] Route seed timed out for ${route.path}; runtime loading remains enabled.`, error);
        failureBudget.failure();
        return;
      }
      console.warn(
        `[hydration] Route seed unavailable for ${route.path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    // A route-specific backend failure must not make the deploy appear stuck:
    // runtime hydration remains available for that route, so only throttle
    // requests after a successful seed.
    if (seeded && writeHydrationAssets(route)) {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, STATIC_CONTENT_REQUEST_COOLDOWN_MS));
    }
  };
  await runWithConcurrency(eligibleRoutes, STATIC_CONTENT_CONCURRENCY, seedRoute);
  return assets;
}

async function writeStaticRouteRegistryAsset(entries, generatedAt) {
  return writeStaticHydrationAsset(
    "route-registry",
    [{
      cacheKey: routeRegistryCacheKey(configuredLanguageCodes[0] || defaultLanguage, configuredLanguageCodes),
      value: entries,
      dependencies: ["route:/", "translation:global"],
    }],
    generatedAt,
  );
}

async function loadStaticHydrationSeed(task, languageCode) {
  const attempts = task.name === "navigation" ? 3 : 2;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await task.load();
    } catch (error) {
      lastError = error;
      if (/timed out|aborted/i.test(error instanceof Error ? error.message : String(error))) {
        throw error;
      }
      if (attempt < attempts) {
        console.warn(
          `[hydration] Retrying ${task.name} seed for ${languageCode} after attempt ${attempt}: ${error instanceof Error ? error.message : String(error)}`,
        );
        await new Promise((resolveDelay) => setTimeout(resolveDelay, attempt * 750));
      }
    }
  }
  throw lastError;
}

async function buildStaticHydrationAssets(languages, generatedAt) {
  if (!graphqlEndpoint) return new Map();
  const [
    { getAiAssistantConfiguration, getNavigationData },
    { getCommerceCatalog },
    { getBlogData, getBlogSummaryData },
    { getCommunityData, getCommunityFeedData },
  ] = await Promise.all([
    import("../src/lib/navigation.ts"),
    import("../src/lib/commerce.ts"),
    import("../src/lib/blog.ts"),
    import("../src/lib/community.ts"),
  ]);
  const assetsByLanguage = new Map();

  for (const language of languages) {
    const languageCode = language.routeCode.toLowerCase();
    const backendLanguageCode = language.backendCode || languageCode.toUpperCase();
    const tasks = [
      {
        name: "navigation",
        enabled: true,
        load: async () => {
          const [navigation, assistant] = await Promise.all([
            getNavigationData(languageCode),
            getAiAssistantConfiguration(languageCode),
          ]);
          return { assistant, navigation };
        },
        entries: ({ assistant, navigation }) => [
          {
            cacheKey: navigationDataCacheKey(languageCode),
            value: navigation,
            dependencies: ["config:storefront", "menu:global", `translation:${languageCode}`],
          },
          ...(assistant
            ? [{
                cacheKey: `navigation-assistant:v2:${languageCode}`,
                value: assistant,
                dependencies: ["config:storefront", `translation:${languageCode}`],
              }]
            : []),
        ],
      },
      {
        name: "commerce",
        enabled: commerceRoutesAvailable,
        load: () => getCommerceCatalog(languageCode, backendLanguageCode, configuredLanguageCodes),
        entries: (value) => [{
          cacheKey: `commerce-data:v7:${languageCode}:${backendLanguageCode}`,
          value,
          dependencies: ["product:catalog", `translation:${languageCode}`],
        }],
      },
      {
        name: "blog",
        enabled: backendProfile === "blog" || backendProfile === "full",
        load: () => getBlogData(languageCode, backendLanguageCode),
        entries: (value) => [{
          cacheKey: `blog-data:v5:${languageCode}:${backendLanguageCode}`,
          value,
          dependencies: ["post:archive", `translation:${languageCode}`],
        }],
      },
      {
        name: "blogSummary",
        enabled: backendProfile === "blog" || backendProfile === "full",
        load: () => getBlogSummaryData(languageCode, backendLanguageCode),
        entries: (value) => [{
          cacheKey: `blog-data:summary:v1:${languageCode}:${backendLanguageCode}`,
          value,
          dependencies: ["post:archive", `translation:${languageCode}`],
        }],
      },
      {
        name: "community",
        enabled: backendProfile === "full",
        load: () => getCommunityData(languageCode, backendLanguageCode),
        entries: (value) => [{
          cacheKey: `community:v12:${languageCode}:${backendLanguageCode}:0:0`,
          value,
          dependencies: ["community:public", `translation:${languageCode}`],
        }],
      },
      {
        name: "communityFeed",
        enabled: backendProfile !== "shell",
        load: () => getCommunityFeedData(languageCode, backendLanguageCode),
        entries: (value) => [{
          cacheKey: `community:feed:v2:${languageCode}:${backendLanguageCode}:public:0`,
          value,
          dependencies: ["community:public", `translation:${languageCode}`],
        }],
      },
    ].filter(({ enabled }) => enabled);
    const [navigationTask, ...contentTasks] = tasks;
    const navigationResult = await loadStaticHydrationSeed(navigationTask, languageCode)
      .then((value) => ({ status: "fulfilled", value }))
      .catch((reason) => ({ status: "rejected", reason }));
    if (navigationResult.status === "fulfilled") {
      staticHydrationNavigationByLanguage.set(languageCode, navigationResult.value);
      if (languageCode === defaultLanguage) {
        synchronizeStaticChromeWithHydrationSeed(navigationResult.value);
      }
    }
    const contentResults = [];
    for (const task of contentTasks) {
      try {
        contentResults.push({
          status: "fulfilled",
          value: await loadStaticHydrationSeed(task, languageCode),
        });
      } catch (reason) {
        contentResults.push({ status: "rejected", reason });
      }
    }
    const results = [navigationResult, ...contentResults];
    const languageAssets = {};
    for (let index = 0; index < results.length; index += 1) {
      const result = results[index];
      const task = tasks[index];
      if (result.status === "rejected") {
        console.warn(
          `[hydration] ${task.name} seed unavailable for ${languageCode}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`,
        );
        continue;
      }
      if (result.value?.enrichmentIncomplete) {
        console.warn(`[hydration] Skipping incomplete ${task.name} seed for ${languageCode}; runtime loading remains enabled.`);
        continue;
      }
      languageAssets[task.name] = await writeStaticHydrationAsset(
        `${task.name}-${languageCode}`,
        task.entries(result.value),
        generatedAt,
      );
    }
    assetsByLanguage.set(languageCode, languageAssets);
  }
  return assetsByLanguage;
}

function synchronizeStaticChromeWithHydrationSeed({ assistant, navigation }) {
  const configuration = navigation?.storefrontConfig;
  const layout = configuration?.layout;
  const features = configuration?.features;
  const baseCurrency = typeof configuration?.baseCurrency === "string" && configuration.baseCurrency.trim()
    ? configuration.baseCurrency.trim().toUpperCase()
    : staticChromeConfig.headerControls.baseCurrency;
  const selectedCurrency = Array.isArray(configuration?.currencies)
    ? configuration.currencies.find((currency) => currency?.code?.toUpperCase() === baseCurrency)
    : null;
  const assistantIcon = configuration?.headerIcons?.assistant;
  const assistantMedia = configuration?.headerIconMedia?.assistant;
  staticChromeConfig = {
    ...staticChromeConfig,
    themeMaxWidthPx: Number.isInteger(layout?.themeMaxWidthPx)
      ? layout.themeMaxWidthPx
      : staticChromeConfig.themeMaxWidthPx,
    themeRadiusPx: Number.isInteger(layout?.themeRadiusPx)
      ? layout.themeRadiusPx
      : staticChromeConfig.themeRadiusPx,
    headerSticky: layout?.headerSticky !== false,
    headerLogoVariant: ["text", "image", "text-image"].includes(layout?.headerLogoVariant)
      ? layout.headerLogoVariant
      : staticChromeConfig.headerLogoVariant,
    headerArrangement: ["classic", "single-row", "centered", "island"].includes(layout?.headerArrangement)
      ? layout.headerArrangement
      : staticChromeConfig.headerArrangement,
    showHeaderLogo: layout?.showHeaderLogo !== false,
    navigationItems: navigation?.header?.length
      ? navigation.header
      : staticChromeConfig.navigationItems,
    headerControls: {
      ...staticChromeConfig.headerControls,
      baseCurrency,
      currencySymbol: typeof selectedCurrency?.symbol === "string" && selectedCurrency.symbol.trim()
        ? selectedCurrency.symbol.trim()
        : baseCurrency,
      features: {
        ...staticChromeConfig.headerControls.features,
        ...features,
      },
      layout: {
        ...staticChromeConfig.headerControls.layout,
        ...layout,
      },
      assistant: {
        ...staticChromeConfig.headerControls.assistant,
        enabled: assistant?.enabled === true,
        showHeader: assistant?.showHeader === true || assistant?.placement === "header",
        showFixed: assistant?.showFixed === true || assistant?.placement === "fixed",
      },
      icons: {
        ...staticChromeConfig.headerControls.icons,
        ...configuration?.headerIcons,
        ...(typeof assistantIcon === "string" && assistantIcon.trim()
          ? { assistant: assistantIcon.trim() }
          : {}),
      },
      media: {
        ...staticChromeConfig.headerControls.media,
        ...configuration?.headerIconMedia,
        assistant: typeof assistantMedia === "string" ? assistantMedia.trim() : "",
      },
    },
  };
}

function staticHydrationUrlsForRoute(route, renderedMarkup) {
  const assets = staticHydrationAssets.get(route.lang.toLowerCase());
  if (!assets) return [];
  const localeAssets = [...staticHydrationAssets.values()];
  const requirements = resolveBackendDataRequirements(backendProfile, route.path, renderedMarkup);
  const urls = localeAssets.map(({ navigation }) => navigation);
  if (requirements.commerce) {
    urls.push(...localeAssets.map(({ commerce }) => commerce));
  }
  if (requirements.blog) {
    const summaryOnly = canUseHomepageBlogSummary(route.path, renderedMarkup);
    urls.push(...localeAssets.map((locale) => summaryOnly ? locale.blogSummary : locale.blog));
  }
  if (requirements.community) {
    const feedOnly = canUseHomepageCommunityFeed(route.path, renderedMarkup);
    urls.push(...localeAssets.map((locale) => feedOnly ? locale.communityFeed : locale.community));
  }
  return [...new Set(urls.filter(Boolean))];
}

function staticPageHydrationUrlsForRoute(route) {
  const routeAsset = staticContentHydrationAssets.get(route.path);
  if (!route.cmsPage) return routeAsset ? [routeAsset] : [];
  const translatedPaths = route.cmsPage.translations.map(({ uri }) => normalizedRoutePath(uri));
  const translatedIds = route.cmsPage.translations.map(({ databaseId }) => `id:${databaseId}`);
  return [...new Set(
    [
      routeAsset,
      ...[route.path, ...translatedPaths, ...translatedIds]
        .map((path) => staticPageHydrationAssets.get(path)),
    ]
      .filter(Boolean),
  )];
}

async function fetchStaticStylesheet(stylesheetUrl) {
  const response = await fetch(stylesheetUrl, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    throw new Error(`WordPress stylesheet request failed with status ${response.status}: ${stylesheetUrl}`);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!/^text\/css(?:;|$)/i.test(contentType)) {
    throw new Error(`WordPress stylesheet returned ${contentType || "no content type"}: ${stylesheetUrl}`);
  }
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > 512_000) {
    throw new Error(`WordPress stylesheet exceeds the 512 KB build limit: ${stylesheetUrl}`);
  }
  const css = await response.text();
  if (Buffer.byteLength(css, "utf8") > 512_000) {
    throw new Error(`WordPress stylesheet exceeds the 512 KB build limit: ${stylesheetUrl}`);
  }
  if (/@import\b/i.test(css)) {
    throw new Error(`WordPress stylesheet contains an unsupported @import rule: ${stylesheetUrl}`);
  }
  return rewriteStaticStylesheetUrls(css, stylesheetUrl);
}

function rewriteStaticStylesheetUrls(css, stylesheetUrl) {
  return css.replace(/url\(\s*(["']?)([^"'()]+)\1\s*\)/gi, (match, _quote, value) => {
    const source = value.trim();
    if (!source || /^(?:data:|https?:|#)/i.test(source)) return match;
    try {
      const resolved = new URL(source, stylesheetUrl);
      return `url("${resolved.href.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}")`;
    } catch {
      throw new Error(`WordPress stylesheet contains an invalid resource URL: ${source}`);
    }
  });
}

function renderStaticThemeVariables(colors, brandPalette, brandGradientStyle, themeMaxWidthPx, themeRadiusPx) {
  const findColor = (...slugs) => colors.find(({ slug }) => slugs.includes(slug))?.color;
  const background = parseStaticHexColor(findColor("background"));
  const foreground = parseStaticHexColor(findColor("foreground"));
  const declarations = brandPaletteCssVariables(brandPalette, brandGradientStyle);
  declarations.push(`--storefront-static-max-width:${themeMaxWidthPx}px`);
  declarations.push(`--theme-radius:${themeRadiusPx}px`);
  if (background) declarations.push(`--theme-background:${background.join(" ")}`);
  if (foreground) declarations.push(`--theme-foreground:${foreground.join(" ")}`);
  return declarations.length ? `:root{${declarations.join(";")}}` : "";
}

function parseStaticHexColor(value) {
  const match = typeof value === "string" ? value.trim().match(/^#([\da-f]{6})$/i) : null;
  if (!match) return null;
  return [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16));
}

function manifestIconType(url) {
  const extension = url.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  return {
    png: "image/png",
    svg: "image/svg+xml",
    webp: "image/webp",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    ico: "image/x-icon",
  }[extension];
}

// Brand the PWA manifest per project instead of shipping the default Superfunky identity.
async function writeProjectManifest(chromeConfig) {
  const manifestPath = resolve(outputDirectory, "manifest.webmanifest");
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    return;
  }
  const name = chromeConfig.storeName?.trim();
  if (name) {
    manifest.name = name;
    manifest.short_name = name.length > 12 ? name.slice(0, 12).trim() : name;
  }
  if (chromeConfig.tagline?.trim()) manifest.description = chromeConfig.tagline.trim();
  manifest.lang = defaultLanguage;
  const manifestIconUrl = staticSiteIconHref || chromeConfig.iconUrl || staticSiteIcons.apple || staticSiteIcons.ico || staticSiteIcons.svg;
  if (manifestIconUrl) {
    const type = manifestIconType(manifestIconUrl);
    manifest.icons = [
      { src: manifestIconUrl, sizes: "192x192 512x512", ...(type ? { type } : {}), purpose: "any" },
      { src: manifestIconUrl, sizes: "192x192 512x512", ...(type ? { type } : {}), purpose: "maskable" },
    ];
    manifest.shortcuts = (manifest.shortcuts || []).map((shortcut) => ({
      ...shortcut,
      icons: [{ src: manifestIconUrl, sizes: "192x192", ...(type ? { type } : {}) }],
    }));
  }
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

async function writeControlledFile(path, enabled, content) {
  const target = resolve(outputDirectory, path);
  if (!enabled) {
    await rm(target, { force: true });
    return;
  }
  await mkdir(resolve(target, ".."), { recursive: true });
  await writeFile(target, content.endsWith("\n") ? content : `${content}\n`);
}

async function writeAppleMerchantFile(configuredContent) {
  const path = ".well-known/apple-developer-merchantid-domain-association";
  const target = resolve(outputDirectory, path);
  if (configuredContent.trim()) {
    await mkdir(resolve(target, ".."), { recursive: true });
    await writeFile(target, configuredContent);
    return true;
  }

  try {
    const existingContent = await readFile(target, "utf8");
    if (existingContent.trim()) return true;
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await rm(target, { force: true });
  return false;
}

function parseJsonSetting(value, fallback, label) {
  try {
    return JSON.parse(value);
  } catch {
    console.warn(`${label} contained invalid JSON; using its safe fallback.`);
    return fallback;
  }
}

// Real 404 documents for Netlify: the editable CMS 404 page per language, else a branded static page.
async function writeNotFoundPages() {
  const languages = [...new Set([defaultLanguage, ...configuredLanguageCodes])];
  const fallbackHtml = replaceSiteIconLinks(renderFallbackNotFoundHtml({
    siteName: staticChromeConfig.storeName,
    iconUrl: staticSiteIconHref || staticChromeConfig.iconUrl,
    lang: defaultLanguage,
    themeCss: renderStaticThemeVariables(
      staticChromeConfig.colors,
      staticChromeConfig.brandPalette,
      staticChromeConfig.brandGradientStyle,
      staticChromeConfig.themeMaxWidthPx,
      staticChromeConfig.themeRadiusPx,
    ),
  }), staticSiteIconHref || staticChromeConfig.iconUrl, escapeAttribute, staticSiteIcons);
  for (const language of languages) {
    const cmsRoute = selectCmsNotFoundRoute(routes, language, defaultLanguage);
    const html = cmsRoute
      ? await renderRoute(cmsRoute, { notFoundDocument: true })
      : injectBuildScripts(injectFallbackStyles(fallbackHtml, staticStyleAsset, escapeAttribute, { hasRuntime: false }), staticGenerationConfig);
    const isDefault = language === defaultLanguage;
    const target = isDefault ? "404.html" : `${language}/404.html`;
    if (!isDefault && !cmsRoute) continue;
    await mkdir(dirname(resolve(outputDirectory, target)), { recursive: true });
    await writeFile(resolve(outputDirectory, target), html);
  }
}

function renderRedirects(appleMerchantFileEnabled) {
  const rules = parseJsonSetting(staticGenerationConfig.redirectRules, [], "Frontend redirects");
  const renderedRules = Array.isArray(rules)
    ? rules.flatMap((rule) => {
        const from = typeof rule?.from === "string" ? rule.from.trim() : "";
        const to = typeof rule?.to === "string" ? rule.to.trim() : "";
        const status = [200, 301, 302, 307, 308].includes(Number(rule?.status)) ? Number(rule.status) : 301;
        if (!from.startsWith("/") || !to || /[\r\n\s]/.test(from) || /[\r\n\s]/.test(to)) return [];
        return [{ rendered: `${from}  ${to}  ${status}${rule.force ? "!" : ""}`, status }];
      })
    : [];
  const redirectRules = renderedRules.filter(({ status }) => status !== 200).map(({ rendered }) => rendered);
  const rewriteRules = renderedRules.filter(({ status }) => status === 200).map(({ rendered }) => rendered);
  const cmsRouteRedirects = routes.flatMap(({ path, redirectFrom }) =>
    redirectFrom && redirectFrom !== path ? [`${redirectFrom}  ${path}  301`] : []);
  const sitemapFallback = staticGenerationConfig.sitemapEnabled ? [] : ["/sitemap  /index.html  404"];
  const appleMerchantFallback = appleMerchantFileEnabled
    ? []
    : ["/.well-known/apple-developer-merchantid-domain-association  /index.html  404"];
  const ardFallback = staticGenerationConfig.ardEnabled ? [] : ["/.well-known/ard.json  /index.html  404"];
  const mediaDocumentProxy = graphqlEndpoint
    ? [mediaDocumentProxyRule(backendBaseUrl)]
    : [];
  const opaqueMediaProxy = [...publicMediaProxyRoutes]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([publicPath, target]) => `${publicPath}  ${target}  200!`);
  // Crawlers request these root paths directly, bypassing the page's <link> tags.
  const siteIconProxy = siteIconRedirects(staticSiteIconHref || staticChromeConfig.iconUrl, staticSiteIcons);
  return composeNetlifyRedirects(staticGenerationConfig.netlifyRedirects, [
    "/login  /auth  301",
    ...homepageAliasRules(configuredLanguageCodes.length > 1 ? configuredLanguageCodes : []),
    "/product.feed.xml  /product-feed.xml  301",
    ...redirectRules,
    ...cmsRouteRedirects,
    ...cmsNotFoundRouteRules(routes, configuredLanguageCodes, defaultLanguage),
    ...sitemapFallback,
    ...appleMerchantFallback,
    ...ardFallback,
    ...(artifactDelivery?.mode === "artifact" && artifactDelivery.delivery !== "static-first"
      ? artifactProxyRedirects(artifactDelivery.manifest, artifactDelivery.origin)
      : []),
    ...opaqueMediaProxy,
    ...mediaDocumentProxy,
    ...siteIconProxy,
    ...rewriteRules,
    ...NOT_FOUND_ASSET_RULES,
    "/*  /app-shell.html  200",
  ]);
}

function renderHeaders() {
  const headers = parseJsonSetting(staticGenerationConfig.securityHeaders, DEFAULT_SECURITY_HEADERS, "Security headers");
  const configuredRootHeaders = staticGenerationConfig.securityHeadersEnabled && headers && typeof headers === "object"
    ? Object.entries(headers)
        .filter(([name, value]) => name && typeof value === "string" && !/[\r\n]/.test(value))
        .map(([name, value]) => [
          name,
          name.toLowerCase() === "content-security-policy"
            ? withStorefrontEditorPolicy(value, graphqlEndpoint)
            : value,
        ])
    : [];
  const rootHeaders = [
    ...configuredRootHeaders.filter(([name]) => name.toLowerCase() !== "cache-control"),
    ["Cache-Control", "public, max-age=0, must-revalidate"],
  ];
  return [
    "/*",
    ...rootHeaders.map(([name, value]) => `  ${name}: ${value}`),
    "",
    "/order/*",
    "  X-Robots-Tag: noindex, nofollow, noarchive, nosnippet",
    "  Cache-Control: private, no-store, max-age=0",
    "",
    "/shortcodes",
    "  X-Robots-Tag: noindex, nofollow, noarchive, nosnippet",
    "",
    "/shortcodes/*",
    "  X-Robots-Tag: noindex, nofollow, noarchive, nosnippet",
    "",
    "/layout-studio",
    "  X-Robots-Tag: noindex, nofollow, noarchive, nosnippet",
    "",
    "/layout-studio/*",
    "  X-Robots-Tag: noindex, nofollow, noarchive, nosnippet",
    "",
    "/assets/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/sw.js",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "",
    "/manifest.webmanifest",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "",
    "/.well-known/funkycommerce-tailwind-index.json",
    "  Content-Type: application/json; charset=UTF-8",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "",
    "/.well-known/ard.json",
    "  Content-Type: application/json; charset=UTF-8",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "",
    "/.well-known/apple-developer-merchantid-domain-association",
    "  Content-Type: text/plain; charset=UTF-8",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "",
    ...staticGenerationConfig.netlifyHeaders.split("\n"),
  ].join("\n");
}

let staticGenerationConfig = DEFAULT_STATIC_GENERATION_CONFIG;
try {
  staticGenerationConfig = await discoverStaticGenerationConfig();
} catch (error) {
  if (process.env.CMS_STATIC_GENERATION_REQUIRED === "true") throw error;
  console.warn(
    `Static-generation configuration discovery skipped: ${error instanceof Error ? error.message : String(error)}`,
  );
}
staticGenerationConfig.netlifyRedirects = validateNetlifyRedirects(staticGenerationConfig.netlifyRedirects);
staticGenerationConfig.netlifyHeaders = validateNetlifyHeaders(staticGenerationConfig.netlifyHeaders);

let configuredLanguages = [];
let configuredLanguageCodes = [];
try {
  configuredLanguages = await discoverLanguages();
  configuredLanguageCodes = configuredLanguages.map(({ routeCode }) => routeCode);
} catch (error) {
  if (backendProfile === "full") {
    throw new Error(
      `Language discovery failed; refusing to generate a partial sitemap: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  console.warn(
    `Optional language discovery unavailable for the ${backendProfile} profile; generating single-language routes: ${error instanceof Error ? error.message : String(error)}`,
  );
}

let staticChromeConfig = DEFAULT_STATIC_CHROME;
let staticSiteIconHref = "";
let staticSiteIcons = { svg: "", ico: "", apple: "" };
try {
  staticChromeConfig = await discoverStaticChrome();
} catch (error) {
  if (artifactConfig.delivery === "static-first" && isBackendTimeoutError(error)) {
    throw error;
  }
  console.warn(
    `Static chrome discovery skipped: ${error instanceof Error ? error.message : String(error)}`,
  );
}
const configuredIcons = {
  svg: safeStaticMediaUrl(staticGenerationConfig.faviconSvgUrl),
  ico: safeStaticMediaUrl(staticGenerationConfig.faviconIcoUrl),
  apple: safeStaticMediaUrl(staticGenerationConfig.appleTouchUrl),
};
const [baseIcon, svgIcon, icoIcon, appleIcon] = await Promise.all([
  selfHostSiteIcon(staticChromeConfig.iconUrl, outputDirectory),
  selfHostSiteIcon(configuredIcons.svg, outputDirectory, fetch, "site-favicon-svg"),
  selfHostSiteIcon(configuredIcons.ico, outputDirectory, fetch, "site-favicon-ico"),
  selfHostSiteIcon(configuredIcons.apple, outputDirectory, fetch, "site-apple-touch"),
]);
staticSiteIconHref = baseIcon;
staticSiteIcons = { svg: svgIcon || configuredIcons.svg, ico: icoIcon || configuredIcons.ico, apple: appleIcon || configuredIcons.apple };
const staticStyleAsset = await buildStaticStyleAsset(staticChromeConfig);
// The WordPress backend host must never become the public canonical/sitemap origin; crawlers would index it.
function isBackendHostUrl(value) {
  try {
    return Boolean(value && graphqlEndpoint && new URL(value).hostname === new URL(graphqlEndpoint).hostname);
  } catch {
    return false;
  }
}
const publicSiteUrlCandidates = [
  environmentSiteUrl,
  staticGenerationConfig.frontendUrl,
  process.env.URL,
  process.env.DEPLOY_PRIME_URL,
].map((value) => value?.trim().replace(/\/+$/, "")).filter(Boolean);
const effectiveSiteUrl = publicSiteUrlCandidates.find((value) => !isBackendHostUrl(value));
if (effectiveSiteUrl !== publicSiteUrlCandidates[0] && publicSiteUrlCandidates[0]) {
  console.warn(`[seo] VITE_SITE_URL (${publicSiteUrlCandidates[0]}) points at the WordPress backend; using ${effectiveSiteUrl || "a relative origin"} for canonical, hreflang and sitemap URLs. Set VITE_SITE_URL to the public storefront domain.`);
}
const sitemapOrigin = effectiveSiteUrl || "http://localhost:4173";

let routeSeoSupported = false;
try {
  routeSeoSupported = await discoverRouteSeoSupport();
} catch (error) {
  console.warn(
    `Optional route SEO discovery unavailable for the ${backendProfile} profile: ${error instanceof Error ? error.message : String(error)}`,
  );
}

let publicRobotsSupported = false;
try {
  publicRobotsSupported = await discoverPublicRobotsSupport();
} catch (error) {
  console.warn(
    `Optional public robots discovery unavailable; using core route metadata: ${error instanceof Error ? error.message : String(error)}`,
  );
}

let specialPagesSupported = false;
try {
  specialPagesSupported = await discoverSpecialPageSupport();
} catch (error) {
  console.warn(
    `Optional special-page discovery unavailable; using conventional legal-page slugs: ${error instanceof Error ? error.message : String(error)}`,
  );
}

let shopPagesSupported = false;
try {
  shopPagesSupported = await discoverShopPageSupport();
} catch (error) {
  console.warn(
    `Optional shop-page discovery unavailable; using shortcode and conventional shop paths: ${error instanceof Error ? error.message : String(error)}`,
  );
}

let cmsRoutes = [];
try {
  cmsRoutes = await discoverCmsRoutes({
    publicRobotsSupported,
    seoSupported: routeSeoSupported,
    specialPagesSupported,
    shopPagesSupported,
  });
} catch (error) {
  throw new Error(
    `CMS route discovery failed; refusing to generate a partial sitemap: ${error instanceof Error ? error.message : String(error)}`,
    { cause: error },
  );
}

let communityRoutes = [];
if (backendProfile === "full") {
  try {
    communityRoutes = await discoverCommunityRoutes();
  } catch (error) {
    console.warn(
      `Optional community detail route discovery unavailable; using stable community directory routes: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

const routesByPath = new Map();
for (const route of cmsRoutes) routesByPath.set(route.path, route);
for (const route of communityRoutes) routesByPath.set(route.path, route);
const discoveredRoutes = [...cmsRoutes, ...communityRoutes];
const stableLanguageCodes = configuredLanguageCodes.length >= 2 ? configuredLanguageCodes : [configuredLanguageCodes[0] || defaultLanguage];
const hiddenPresentationPaths = new Set(
  ["/shortcodes", "/layout-studio"].flatMap((path) => [
    path,
    ...stableLanguageCodes.map((languageCode) =>
      normalizeLanguageRoutePath(path, languageCode, configuredLanguageCodes)),
  ]),
);
for (const path of hiddenPresentationPaths) routesByPath.delete(path);
for (const stableRoute of stableRoutes) {
  for (const languageCode of stableLanguageCodes) {
    if (!stableRouteIsAvailable(stableRoute, discoveredRoutes, languageCode)) continue;
    const route = {
      ...stableRoute,
      path: normalizeLanguageRoutePath(stableRoute.path, languageCode, configuredLanguageCodes),
      lang: languageCode,
    };
    if (route.path === "/sitemap" && !staticGenerationConfig.sitemapEnabled) continue;
    const cmsRoute = routesByPath.get(route.path);
    routesByPath.set(route.path, {
      ...route,
      ...cmsRoute,
      robots: route.robots,
      indexable: route.indexable,
      path: route.path,
      lang: cmsRoute?.lang || route.lang,
      source: cmsRoute?.source || "stable",
      type: cmsRoute?.type || route.type || "StorefrontRoute",
    });
  }
}
const routes = [...routesByPath.values()].sort((left, right) => left.path.localeCompare(right.path));
const privateRoutePaths = new Set(
  stableRoutes
    .filter(({ indexable }) => !indexable)
    .flatMap(({ path }) =>
      stableLanguageCodes.map((languageCode) =>
        normalizeLanguageRoutePath(path, languageCode, configuredLanguageCodes))),
);
const sitemapRoutes = routes.filter(({ path, source, indexable }) =>
  !privateRoutePaths.has(path) && (source === "cms" || indexable));
const sitemapRoutePaths = new Set(sitemapRoutes.map(({ path }) => path));
const generatedAt = new Date().toISOString();
await stampServiceWorkerVersion(generatedAt);
const hydrationLanguages = stableLanguageCodes.map((routeCode) =>
  configuredLanguages.find((language) => language.routeCode === routeCode)
  || { routeCode, backendCode: routeCode.toUpperCase() });
staticRouteRegistryEntries = buildStaticRouteRegistryEntries(routes);
try {
  staticHydrationAssets = await buildStaticHydrationAssets(hydrationLanguages, generatedAt);
  staticRouteRegistryAsset = await writeStaticRouteRegistryAsset(staticRouteRegistryEntries, generatedAt);
  staticPageHydrationAssets = await buildStaticPageHydrationAssets(routes, generatedAt);
  staticContentHydrationAssets = await buildStaticContentHydrationAssets(routes, hydrationLanguages, generatedAt);
  const postHydrationAssets = Object.fromEntries(
    routes.filter((route) => route.type === "Post" && staticContentHydrationAssets.has(route.path))
      .map((route) => [route.path === "/" ? "/" : route.path.replace(/\/+$/, ""), staticContentHydrationAssets.get(route.path)]),
  );
  await writeFile(resolve(outputDirectory, "assets/storefront-post-hydration.json"), JSON.stringify(postHydrationAssets));
} catch (error) {
  console.warn(
    `[hydration] Static data assets unavailable; runtime loading remains enabled: ${error instanceof Error ? error.message : String(error)}`,
  );
}
await rm(resolve(outputDirectory, "storefront-shell.json"), { force: true });
if (artifactConfig.mode !== "off") {
  const manifest = createShellManifest({
    html: template,
    routes,
    localeCodes: configuredLanguageCodes,
    siteKey: artifactConfig.siteKey,
    artifactOrigin: artifactConfig.origin,
    shellVersion: process.env.STOREFRONT_ARTIFACT_SHELL_VERSION
      || process.env.COMMIT_REF
      || process.env.DEPLOY_ID,
    builtAt: generatedAt,
  });
  const publication = await publishShellManifestForMode({
    mode: artifactConfig.mode,
    delivery: artifactConfig.delivery,
    manifest,
    artifactOrigin: artifactConfig.origin,
    signingSecret: artifactConfig.signingSecret,
  });
  if (!publication.published) {
    const signingHint = publication.error?.includes("artifact_invalid_signature")
      ? " Ensure the deployment STOREFRONT_ARTIFACT_SIGNING_SECRET exactly matches WordPress Build & Deploy > Artifact signing secret."
      : "";
    console.warn(
      `[artifacts] Shell registration failed; static delivery remains authoritative: ${publication.error}${signingHint}`,
    );
  }
  artifactDelivery = {
    mode: artifactConfig.mode,
    delivery: artifactConfig.delivery,
    origin: artifactConfig.origin,
    manifest,
    registration: publication.registration,
    registrationError: publication.error,
  };
  await writeFile(resolve(outputDirectory, "storefront-shell.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}
if (!staticGenerationConfig.sitemapEnabled) {
  await rm(resolve(outputDirectory, "sitemap"), { recursive: true, force: true });
}

await runWithConcurrency(routes, 6, async (route) => {
  const routeDirectory = resolve(outputDirectory, prerenderRouteDirectoryPath(route.path));
  await mkdir(routeDirectory, { recursive: true });
  await writeFile(resolve(routeDirectory, "index.html"), await renderRoute(route));
});

await writeFile(
  resolve(outputDirectory, "app-shell.html"),
  injectBuildScripts(
    injectFallbackStyles(
      replaceSiteIconLinks(
        brandFallbackShell(template, staticChromeConfig.storeName, staticChromeConfig.tagline, escapeAttribute),
        staticSiteIconHref || staticChromeConfig.iconUrl,
        escapeAttribute,
        staticSiteIcons,
      ),
      staticStyleAsset,
      escapeAttribute,
    ),
    staticGenerationConfig,
  ),
);
await writeNotFoundPages();

await writeFile(
  resolve(outputDirectory, "static-routes.json"),
  `${JSON.stringify({
    version: 5,
    generatedAt,
    sitemapEnabled: staticGenerationConfig.sitemapEnabled,
    routes: routes.map(({ path, lang, title, description, source, type, indexable }) => ({
      path,
      lang,
      title,
      description,
      source,
      type,
      indexable,
      listed: sitemapRoutePaths.has(path),
    })),
  }, null, 2)}\n`,
);

const sitemapXml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...sitemapRoutes.map(({ path }) => `  <url><loc>${escapeAttribute(sitemapUrl(sitemapOrigin, path))}</loc></url>`),
  "</urlset>",
  "",
].join("\n");
await writeControlledFile("sitemap.xml", staticGenerationConfig.sitemapEnabled, sitemapXml);

await writeProjectManifest(staticChromeConfig);

await writeControlledFile("robots.txt", staticGenerationConfig.robotsEnabled, staticGenerationConfig.robotsTxt);

await writeControlledFile("llms.txt", staticGenerationConfig.llmsEnabled, staticGenerationConfig.llmsTxt);
await writeControlledFile("llms-full.txt", staticGenerationConfig.llmsFullEnabled, staticGenerationConfig.llmsFullTxt);
await writeControlledFile("ai-brand-voice.txt", staticGenerationConfig.aiBrandVoiceEnabled, staticGenerationConfig.aiBrandVoice);
await writeControlledFile("ai-products.jsonld", staticGenerationConfig.aiProductsEnabled, staticGenerationConfig.aiProductsJsonld);
await writeControlledFile("ai-ranking-signals.txt", staticGenerationConfig.aiRankingEnabled, staticGenerationConfig.aiRankingSignals);
await writeControlledFile("ai-conversational-faq.json", staticGenerationConfig.aiFaqEnabled, staticGenerationConfig.aiFaqJson);
await writeControlledFile("ai-catalog.json", staticGenerationConfig.aiCatalogEnabled, staticGenerationConfig.aiCatalogJson);
await writeControlledFile(".well-known/ai-catalog.json", staticGenerationConfig.aiCatalogEnabled, staticGenerationConfig.aiCatalogJson);
await writeControlledFile(".well-known/ard.json", staticGenerationConfig.ardEnabled, staticGenerationConfig.ardJson);
await writeControlledFile("ai-hallucination-defense.txt", staticGenerationConfig.aiDefenseEnabled, staticGenerationConfig.aiDefenseTxt);
const appleMerchantFileEnabled = await writeAppleMerchantFile(staticGenerationConfig.appleMerchantFile);
await writeFile(resolve(outputDirectory, "_redirects"), renderRedirects(appleMerchantFileEnabled));
await writeFile(resolve(outputDirectory, "_headers"), renderHeaders());
await writeFile(
  resolve(outputDirectory, "build-info.json"),
  `${JSON.stringify({
    generatedAt,
    badgeId: staticGenerationConfig.buildBadgeId || null,
    routes: routes.length,
    indexableRoutes: routes.filter(({ indexable }) => indexable).length,
    sitemapRoutes: sitemapRoutes.length,
    cmsRoutes: routes.filter(({ source }) => source === "cms").length,
    artifactMode: artifactDelivery?.mode || "off",
    artifactDelivery: artifactDelivery?.delivery || "proxy",
    artifactShellVersion: artifactDelivery?.manifest.shellVersion || null,
    artifactSeedRoutes: artifactDelivery?.manifest.seedRoutes.length || 0,
  }, null, 2)}\n`,
);

const generatedCmsRouteCount = routes.filter(({ source }) => source === "cms").length;
const sitemapSummary = staticGenerationConfig.sitemapEnabled ? `${sitemapRoutes.length} sitemap URLs` : "sitemap disabled";
console.log(`Generated ${routes.length} static route entries (${generatedCmsRouteCount} discovered from CMS); ${sitemapSummary}.`);
