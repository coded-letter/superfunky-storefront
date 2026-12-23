import { parseLocalizedPrice } from "@funky/ui/src/locale/pricing.ts";
import { resolveVariationSwatchColor } from "@funky/ui/src/catalog/variationSwatch.ts";
import { normalizeDisplayLabel } from "@funky/ui/src/seo/htmlEntities.ts";
import type { ProductCardData } from "@funky/ui";
import type { ProductReview, ProductVariationCombo, ProductVariationOption } from "../pages/shared";
import {
  graphqlRequest,
  hasOnlyMissingGraphqlFields,
  backendPathFromUrl,
  restUrl,
  STOREFRONT_BACKEND_PROFILE,
} from "@funky/sdk";
import {
  createCompatibleProductDetailQuery,
  createCoreProductDetailQuery,
  createProductQueryWithoutBrands,
  isMissingProductOptionalFieldSchemaError,
  requestCatalogWithFallback,
  requestCommerceWithFallback,
  requestCommerceWithFallbackChain,
  assertNoCommerceGraphqlErrors,
} from "./commerceGraphqlCompatibility.ts";
import {
  mapSeo,
  type CmsPageSeo,
  type CmsPageTranslation,
  type CmsPublicRobots,
  type RawCmsSeo,
} from "./pages.ts";
import {
  resolveCommerceProductType,
  type CommerceProductType,
} from "../../../../packages/commerce/src/productTypes.ts";
import {
  shouldPreferCoreGraphqlQueries,
  shouldPreferUnscopedCommerceQueries,
} from "./profileGraphqlCompatibility.ts";
import { mapPublicEngagementRating, type PublicEngagementRatingSummary } from "./engagementRatings.ts";
import { normalizeProductPriceBehavior, type ProductPriceBehavior } from "./productPriceMode.ts";
import {
  mapLocalizedCatalogTerms,
  mapLocalizedTerms,
  type RawLocalizedTerm,
  type RawLocalizedTermTranslation,
} from "./commerceTaxonomyLanguage.ts";
import { ARCHIVE_BATCH_SIZE, fetchArchiveNodesInBatches, fetchRestArchiveNodes } from "./archiveSettings.ts";
import { isRestRouteAvailable } from "./restRouteAvailability.ts";

export type { ProductPriceBehavior, ResolvedProductPriceMode } from "./productPriceMode.ts";
export { resolveProductPriceMode } from "./productPriceMode.ts";

export const COMMERCE_SOURCE_LANGUAGE = "pl";

export type { CommerceProductType } from "../../../../packages/commerce/src/productTypes.ts";
export type CommerceTaxonomy = "category" | "tag" | "brand";
export type CommerceTaxonomyIdentifierType = "URI" | "SLUG";

export type CmsProductCard = ProductCardData & {
  slug: string;
  uri: string;
  categorySlugs?: string[];
  tagSlugs?: string[];
  brandSlugs?: string[];
  commerceProductType: CommerceProductType;
  stockStatus: string | null;
  stockQuantity: number | null;
  backordersAllowed?: boolean;
  inStock: boolean | null;
  engagementRating: PublicEngagementRatingSummary;
};

export type CmsProductTerm = {
  id: string;
  databaseId: number;
  name: string;
  slug: string;
  uri: string;
  descriptionHtml: string;
  count: number;
  imageUrl: string | null;
};

export type CmsProductImage = {
  id: string;
  sourceUrl: string;
  altText: string;
  title: string;
};

export type CmsProductAttribute = {
  id: string;
  name: string;
  label: string;
  options: string[];
  variation: boolean;
  visible: boolean;
};

export type CmsProductDetail = {
  id: string;
  databaseId: number;
  name: string;
  slug: string;
  uri: string;
  languageCode: string;
  translations: CmsPageTranslation[];
  card: CmsProductCard;
  shortDescriptionHtml: string;
  descriptionHtml: string;
  sku: string;
  requiresShipping?: boolean | null;
  /** Per-currency manual price overrides keyed by ISO currency code (e.g. "USD": 99.99).
   *  When present for the selected currency, use this instead of rate conversion. */
  currencyPrices: Record<string, number>;
  gallery: CmsProductImage[];
  attributes: CmsProductAttribute[];
  variationOptions: ProductVariationOption[];
  variationCombos: ProductVariationCombo[];
  categories: CmsProductTerm[];
  tags: CmsProductTerm[];
  brands: CmsProductTerm[];
  related: CmsProductCard[];
  upsells: CmsProductCard[];
  crossSells: CmsProductCard[];
  reviews: ProductReview[];
  seo: CmsPageSeo;
  externalButtonText: string | null;
  /** Per-product override of the store-wide "no price" behaviour ("inherit" defers to
   *  the store setting). Use {@link resolveProductPriceMode} to reconcile this with the
   *  product's actual price and the store-wide default. */
  priceBehavior: ProductPriceBehavior;
};

export type CmsCommerceReview = ProductReview & {
  productTitle: string;
  productUri: string;
};

export type CmsCommerceCatalog = {
  requestedLanguageCode: string;
  languageCode: string;
  usesSourceLanguageFallback: boolean;
  products: CmsProductCard[];
  categories: CmsProductTerm[];
  tags: CmsProductTerm[];
  brands: CmsProductTerm[];
  reviews: CmsCommerceReview[];
  hasMoreProducts: boolean;
  enrichmentIncomplete?: boolean;
};

export type CmsProductArchive = {
  taxonomy: CommerceTaxonomy;
  languageCode: string | null;
  translations: CmsPageTranslation[];
  id: string;
  databaseId: number;
  name: string;
  slug: string;
  uri: string;
  descriptionHtml: string;
  count: number;
  imageUrl: string | null;
  products: CmsProductCard[];
  hasMoreProducts: boolean;
  siblings: CmsProductTerm[];
  children: CmsProductTerm[];
  seo: CmsPageSeo;
  enrichmentIncomplete?: boolean;
};

type RawImage = {
  id: string;
  sourceUrl: string | null;
  altText: string | null;
  title: string | null;
};

export type RawTermTranslation = RawLocalizedTermTranslation;
export type RawTerm = RawLocalizedTerm & { image?: RawImage | null };

type RawVariation = {
  id: string;
  databaseId: number;
  sku: string | null;
  price: string | null;
  regularPrice: string | null;
  salePrice: string | null;
  stockStatus: string | null;
  stockQuantity: number | null;
  backordersAllowed?: boolean | null;
  image: RawImage | null;
  attributes: {
    nodes: { id: string; name: string | null; label: string | null; value: string | null }[];
  } | null;
};

export type RawProductCard = {
  __typename: string;
  id: string;
  databaseId: number;
  slug: string | null;
  uri: string | null;
  name: string | null;
  shortDescription: string | null;
  description?: string | null;
  engagementRating: PublicEngagementRatingSummary;
  featured: boolean | null;
  onSale: boolean | null;
  image: RawImage | null;
  galleryImages: { nodes: RawImage[] } | null;
  productCategories: { nodes: RawTerm[] } | null;
  productTags: { nodes: RawTerm[] } | null;
  productBrands: { nodes: RawTerm[] } | null;
  price?: string | null;
  regularPrice?: string | null;
  salePrice?: string | null;
  stockStatus?: string | null;
  stockQuantity?: number | null;
  backordersAllowed?: boolean | null;
  externalUrl?: string | null;
  variations?: { nodes: RawVariation[] } | null;
};

type RawAttribute = {
  id: string;
  name: string | null;
  label: string | null;
  options: (string | null)[] | null;
  variation: boolean | null;
  visible: boolean | null;
};

type RawProductDetail = RawProductCard & {
  description: string | null;
  headlessDescription?: string | null;
  headlessShortDescription?: string | null;
  sku: string | null;
  currencyPrices?: string | null;
  priceBehavior?: string | null;
  funkycommerceRequiresShipping?: boolean | null;
  language?: { code: string | null } | null;
  translations?: ({ databaseId: number; uri: string | null; language: { code: string | null } | null } | null)[] | null;
  attributes?: { nodes: RawAttribute[] } | null;
  related: { nodes: RawProductCard[] } | null;
  upsell: { nodes: RawProductCard[] } | null;
  crossSell?: { nodes: RawProductCard[] } | null;
  reviews: {
    nodes: {
      id: string;
      databaseId: number;
      content: string | null;
      date: string | null;
      parentId: string | null;
      parentDatabaseId: number | null;
      rating: number | null;
      author: { node: { name: string | null } } | null;
    }[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  } | null;
  seo?: RawCmsSeo | null;
  funkycommercePublicRobots?: CmsPublicRobots | null;
  buttonText?: string | null;
};

type CatalogResult = {
  products: { nodes: RawProductCard[]; pageInfo: { hasNextPage: boolean; endCursor?: string | null } } | null;
  productCategories: { nodes: RawTerm[] } | null;
  reviews: {
    nodes: {
      id: string;
      databaseId: number;
      content: string | null;
      date: string | null;
      rating: number | null;
      author: { node: { name: string | null } } | null;
      commentedOn: {
        node: {
          title: string | null;
          uri: string | null;
        } | null;
      } | null;
    }[];
  } | null;
};

type CatalogBrandsResult = {
  productBrands: { nodes: RawTerm[] } | null;
};

type CatalogTagsResult = {
  productTags: { nodes: RawTerm[] } | null;
};

type StoreApiCatalogProduct = {
  id: number;
  extensions?: { "funkycommerce/related"?: { upsell_ids?: number[]; cross_sell_ids?: number[] } };
  name: string;
  slug: string;
  permalink: string;
  short_description?: string;
  description?: string;
  sku?: string;
  type?: string;
  featured?: boolean;
  on_sale?: boolean;
  is_in_stock?: boolean;
  stock_quantity?: number | null;
  review_count?: number;
  prices?: {
    price?: string;
    regular_price?: string;
    sale_price?: string;
    currency_code?: string;
    currency_minor_unit?: number;
  };
  images?: {
    id: number;
    src: string;
    alt?: string;
    name?: string;
  }[];
  categories?: {
    id: number;
    name: string;
    slug: string;
    link?: string;
  }[];
  tags?: {
    id: number;
    name: string;
    slug: string;
    link?: string;
  }[];
  brands?: {
    id: number;
    name: string;
    slug: string;
    link?: string;
  }[];
  attributes?: {
    id: number;
    name: string;
    taxonomy?: string;
    has_variations?: boolean;
    terms?: { id: number; name: string; slug: string }[];
  }[];
  variations?: StoreApiVariation[];
};

type StoreApiReview = {
  id: number;
  product_id: number;
  product_name: string;
  product_permalink: string;
  reviewer: string;
  review: string;
  rating: number;
  date_created: string;
};

type StoreApiVariation = {
  id: number;
  attributes?: { name: string; value: string }[];
  prices?: StoreApiCatalogProduct["prices"];
  image?: { id: number; src: string };
  sku?: string;
  is_in_stock?: boolean;
  stock_quantity?: number | null;
  backorders_allowed?: boolean;
};

type FeaturedProductsResult = {
  products: {
    nodes: RawProductCard[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  } | null;
};

type ProductBrandDirectoryResult = {
  productBrands: {
    nodes: RawTerm[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  } | null;
};

type ProductResult = { product: RawProductDetail | null };

type RawTaxonomySeo = Omit<RawCmsSeo, "schema"> & { schema: { raw: string | null } | null };

type ArchiveResult = {
  archive: (RawTerm & {
    products?: { nodes: RawProductCard[]; pageInfo: { hasNextPage: boolean; endCursor?: string | null } } | null;
    children?: { nodes: RawTerm[] } | null;
    seo?: RawTaxonomySeo | null;
  }) | null;
  siblings: { nodes: RawTerm[] } | null;
  localizedProducts?: { nodes: RawProductCard[]; pageInfo: { hasNextPage: boolean; endCursor?: string | null } } | null;
};

const PRODUCT_CONCRETE_FIELDS = /* GraphQL */ `
  ... on SimpleProduct {
    price
    regularPrice
    salePrice
    stockStatus
    stockQuantity
    backordersAllowed
  }
  ... on VariableProduct {
    price
    regularPrice
    salePrice
    stockStatus
    stockQuantity
    backordersAllowed
    variations(first: 50) {
      nodes {
        id
        databaseId
        sku
        price
        regularPrice
        salePrice
        stockStatus
        stockQuantity
        backordersAllowed
        image {
          id
          sourceUrl
          altText
          title
        }
        attributes {
          nodes {
            id
            name
            label
            value
          }
        }
      }
    }
  }
  ... on ExternalProduct {
    price
    regularPrice
    salePrice
    externalUrl
  }
  ... on GroupProduct {
    price
    regularPrice
    salePrice
  }
`;

/** Reusable Product-interface selection used by catalog, archive, and relationship queries. */
export const PRODUCT_CARD_FIELDS = /* GraphQL */ `
  __typename
  id
  databaseId
  slug
  uri
  name
  shortDescription(format: RENDERED)
  description(format: RENDERED)
  engagementRating {
    average
    count
    guestCount
    authoredCount
    histogram
  }
  featured
  onSale
  image {
    id
    sourceUrl
    altText
    title
  }
  galleryImages(first: 12) {
    nodes {
      id
      sourceUrl
      altText
      title
    }
  }
  productCategories {
    nodes {
      id
      databaseId
      name
      slug
      uri
    }
  }
  productTags {
    nodes {
      id
      databaseId
      name
      slug
      uri
    }
  }
  productBrands {
    nodes {
      id
      databaseId
      name
      slug
      uri
    }
  }
  ${PRODUCT_CONCRETE_FIELDS}
`;

const PRODUCT_CARD_FRAGMENT = /* GraphQL */ `
  fragment StorefrontProductCard on Product {
    ${PRODUCT_CARD_FIELDS}
  }
`;
const FEATURED_PRODUCT_CARD_FRAGMENT = PRODUCT_CARD_FRAGMENT.replace(/\bsourceUrl\b/g, "sourceUrl(size: MEDIUM_LARGE)");
const FEATURED_PRODUCT_CARD_FRAGMENT_WITHOUT_BRANDS = createProductQueryWithoutBrands(FEATURED_PRODUCT_CARD_FRAGMENT);

export const FEATURED_PRODUCT_QUERY = /* GraphQL */ `
  query StorefrontFeaturedProducts($language: LanguageCodeFilterEnum!, $first: Int!, $after: String) {
    products(first: $first, after: $after, where: { featured: true, language: $language }) {
      nodes { ...StorefrontProductCard }
      pageInfo { hasNextPage endCursor }
    }
  }
  ${FEATURED_PRODUCT_CARD_FRAGMENT}
`;

export const COMPATIBLE_FEATURED_PRODUCT_QUERY = createProductQueryWithoutBrands(FEATURED_PRODUCT_QUERY);

export const CORE_FEATURED_PRODUCT_QUERY = /* GraphQL */ `
  query StorefrontFeaturedProductsCore($first: Int!, $after: String) {
    products(first: $first, after: $after, where: { featured: true }) {
      nodes { ...StorefrontProductCard }
      pageInfo { hasNextPage endCursor }
    }
  }
  ${FEATURED_PRODUCT_CARD_FRAGMENT_WITHOUT_BRANDS}
`;

export const PRODUCT_LIST_CARD_FIELDS = /* GraphQL */ `
  __typename
  id
  databaseId
  slug
  uri
  name
  shortDescription(format: RENDERED)
  description(format: RENDERED)
  engagementRating {
    average
    count
    guestCount
    authoredCount
    histogram
  }
  featured
  onSale
  image {
    id
    sourceUrl(size: MEDIUM_LARGE)
    altText
    title
  }
  galleryImages(first: 12) {
    nodes {
      id
      sourceUrl(size: MEDIUM_LARGE)
      altText
      title
    }
  }
  productCategories {
    nodes {
      id
      databaseId
      name
      slug
      uri
    }
  }
  productTags {
    nodes {
      id
      databaseId
      name
      slug
      uri
    }
  }
  productBrands {
    nodes {
      id
      databaseId
      name
      slug
      uri
    }
  }
  ... on SimpleProduct {
    price
    regularPrice
    salePrice
    stockStatus
    stockQuantity
    backordersAllowed
  }
  ... on VariableProduct {
    price
    regularPrice
    salePrice
    variations(first: 50) {
      nodes {
        id
        databaseId
        sku
        price
        regularPrice
        salePrice
        stockStatus
        stockQuantity
        backordersAllowed
        image {
          id
          sourceUrl(size: MEDIUM_LARGE)
          altText
          title
        }
        attributes {
          nodes {
            id
            name
            label
            value
          }
        }
      }
    }
  }
  ... on ExternalProduct {
    price
    regularPrice
    salePrice
    externalUrl
  }
  ... on GroupProduct {
    price
    regularPrice
    salePrice
  }
`;

const PRODUCT_LIST_CARD_FRAGMENT = /* GraphQL */ `
  fragment StorefrontProductListCard on Product {
    ${PRODUCT_LIST_CARD_FIELDS}
  }
`;
const PRODUCT_LIST_CARD_FRAGMENT_WITHOUT_BRANDS = createProductQueryWithoutBrands(PRODUCT_LIST_CARD_FRAGMENT);

const TERM_FIELDS = /* GraphQL */ `
  id
  databaseId
  name
  slug
  uri
  description
  count
`;

const LOCALIZED_TERM_FIELDS = /* GraphQL */ `
  ${TERM_FIELDS}
  language { code }
  translations {
    id
    databaseId
    uri
    language { code }
  }
`;

const SEO_FIELDS = /* GraphQL */ `
  breadcrumbs { text url }
  canonical
  metaDesc
  metaKeywords
  metaRobotsNofollow
  metaRobotsNoindex
  opengraphAuthor
  opengraphDescription
  opengraphImage { sourceUrl }
  opengraphModifiedTime
  opengraphPublishedTime
  opengraphPublisher
  opengraphSiteName
  opengraphTitle
  opengraphType
  opengraphUrl
  schema { articleType pageType }
  title
  twitterDescription
  twitterTitle
`;

const TAXONOMY_SEO_FIELDS = /* GraphQL */ `
  breadcrumbs { text url }
  canonical
  metaDesc
  metaKeywords
  metaRobotsNofollow
  metaRobotsNoindex
  opengraphAuthor
  opengraphDescription
  opengraphImage { sourceUrl }
  opengraphModifiedTime
  opengraphPublishedTime
  opengraphPublisher
  opengraphSiteName
  opengraphTitle
  opengraphType
  opengraphUrl
  title
  twitterDescription
  twitterTitle
`;

export const CATALOG_QUERY = /* GraphQL */ `
  query StorefrontCommerceCatalog($language: LanguageCodeFilterEnum!, $first: Int = 100, $after: String) {
    products(first: $first, after: $after, where: { language: $language }) {
      nodes { ...StorefrontProductListCard }
      pageInfo { hasNextPage endCursor }
    }
    productCategories(first: 50, where: { hideEmpty: true, language: $language }) {
      nodes {
        ${LOCALIZED_TERM_FIELDS}
        image { id sourceUrl altText title }
      }
    }
    reviews: comments(
      first: 20
      where: {
        contentType: [PRODUCT]
        parent: 0
        statusIn: [APPROVE]
        orderby: COMMENT_DATE
        order: DESC
      }
    ) {
      nodes {
        id
        databaseId
        content(format: RENDERED)
        date
        rating
        author { node { name } }
        commentedOn {
          node {
            ... on Product {
              title: name
              uri
            }
          }
        }
      }
    }
  }
  ${PRODUCT_LIST_CARD_FRAGMENT}
`;
const CATALOG_QUERY_WITHOUT_BRANDS = createProductQueryWithoutBrands(CATALOG_QUERY);

const COMPATIBLE_CATALOG_OPERATIONS = [
  {
    field: "products",
    query: /* GraphQL */ `
      query StorefrontCommerceCatalogCompatibleProducts($first: Int = 100, $after: String) {
        products(first: $first, after: $after) {
          nodes { ...StorefrontProductListCard }
          pageInfo { hasNextPage endCursor }
        }
      }
      ${PRODUCT_LIST_CARD_FRAGMENT_WITHOUT_BRANDS}
    `,
  },
  {
    field: "productCategories",
    query: /* GraphQL */ `
      query StorefrontCommerceCatalogCompatibleCategories {
        productCategories(first: 50, where: { hideEmpty: true }) {
          nodes {
            ${TERM_FIELDS}
            image { id sourceUrl altText title }
          }
        }
      }
    `,
  },
  {
    field: "reviews",
    query: /* GraphQL */ `
      query StorefrontCommerceCatalogCompatibleReviews {
        reviews: comments(
          first: 20
          where: {
            contentType: [PRODUCT]
            parent: 0
            statusIn: [APPROVE]
            orderby: COMMENT_DATE
            order: DESC
          }
        ) {
          nodes {
            id
            databaseId
            content(format: RENDERED)
            date
            rating
            author { node { name } }
            commentedOn {
              node {
                ... on Product {
                  title: name
                  uri
                }
              }
            }
          }
        }
      }
    `,
  },
] as const;

export const CATALOG_TAGS_QUERY = /* GraphQL */ `
  query StorefrontCommerceCatalogTags($language: LanguageCodeFilterEnum!) {
    productTags(first: 50, where: { hideEmpty: true, language: $language }) {
      nodes { ${LOCALIZED_TERM_FIELDS} }
    }
  }
`;

export const COMPATIBLE_CATALOG_TAGS_QUERY = /* GraphQL */ `
  query StorefrontCommerceCatalogTagsCompatible {
    productTags(first: 50, where: { hideEmpty: true }) {
      nodes { ${TERM_FIELDS} }
    }
  }
`;

export const CATALOG_BRANDS_QUERY = /* GraphQL */ `
  query StorefrontCommerceCatalogBrands($language: LanguageCodeFilterEnum!) {
    productBrands(first: 50, where: { hideEmpty: true, language: $language }) {
      nodes {
        ${LOCALIZED_TERM_FIELDS}
        image { id sourceUrl altText title }
      }
    }
  }
`;

export const COMPATIBLE_CATALOG_BRANDS_QUERY = /* GraphQL */ `
  query StorefrontCommerceCatalogBrandsCompatible {
    productBrands(first: 50, where: { hideEmpty: true }) {
      nodes {
        ${TERM_FIELDS}
        image { id sourceUrl altText title }
      }
    }
  }
`;

export const PRODUCT_BRAND_DIRECTORY_QUERY = /* GraphQL */ `
  query StorefrontProductBrandDirectory($after: String, $language: LanguageCodeFilterEnum!) {
    productBrands(first: 100, after: $after, where: { hideEmpty: true, language: $language }) {
      nodes {
        ${LOCALIZED_TERM_FIELDS}
        image { id sourceUrl altText title }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

export const COMPATIBLE_PRODUCT_BRAND_DIRECTORY_QUERY = /* GraphQL */ `
  query StorefrontProductBrandDirectoryCompatible($after: String) {
    productBrands(first: 100, after: $after, where: { hideEmpty: true }) {
      nodes {
        ${TERM_FIELDS}
        image { id sourceUrl altText title }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const PRODUCT_DETAIL_QUERY = /* GraphQL */ `
  query StorefrontProductDetail($slug: ID!) {
    product(id: $slug, idType: SLUG) {
      ...StorefrontProductCard
      description(format: RENDERED)
      headlessDescription
      headlessShortDescription
      sku
      currencyPrices
      priceBehavior
      funkycommerceRequiresShipping
      language { code }
      translations {
        databaseId
        uri
        language { code }
      }
      reviews(first: 100) {
        nodes {
          id
          databaseId
          content(format: RENDERED)
          date
          parentId
          parentDatabaseId
          rating
          author { node { name } }
        }
        pageInfo { hasNextPage endCursor }
      }
      related(first: 12) { nodes { ...StorefrontProductCard } }
      upsell(first: 12) { nodes { ...StorefrontProductCard } }
      seo { ${SEO_FIELDS} }
      funkycommercePublicRobots { noindex nofollow }
      ... on SimpleProduct {
        attributes(first: 100) {
          nodes { id name label options variation visible }
        }
        crossSell(first: 12) { nodes { ...StorefrontProductCard } }
      }
      ... on VariableProduct {
        attributes(first: 100) {
          nodes { id name label options variation visible }
        }
        crossSell(first: 12) { nodes { ...StorefrontProductCard } }
      }
      ... on ExternalProduct {
        buttonText
        attributes(first: 100) {
          nodes { id name label options variation visible }
        }
      }
      ... on GroupProduct {
        attributes(first: 100) {
          nodes { id name label options variation visible }
        }
      }
    }
  }
  ${PRODUCT_CARD_FRAGMENT}
`;

const COMPATIBLE_PRODUCT_DETAIL_QUERY = createCompatibleProductDetailQuery(
  PRODUCT_DETAIL_QUERY,
  SEO_FIELDS,
);
const COMPATIBLE_PRODUCT_DETAIL_QUERY_WITHOUT_BRANDS = createProductQueryWithoutBrands(
  COMPATIBLE_PRODUCT_DETAIL_QUERY,
);
const CORE_PRODUCT_DETAIL_QUERY = createCoreProductDetailQuery(PRODUCT_DETAIL_QUERY);
const PRODUCT_DETAIL_QUERY_WITHOUT_SHIPPING = PRODUCT_DETAIL_QUERY.replace("\n      funkycommerceRequiresShipping", "");
const CORE_PRODUCT_DETAIL_QUERY_WITHOUT_SHIPPING = CORE_PRODUCT_DETAIL_QUERY.replace("\n      funkycommerceRequiresShipping", "");

const PRODUCT_REVIEWS_QUERY = /* GraphQL */ `
  query StorefrontProductReviews($id: ID!, $after: String) {
    product(id: $id, idType: DATABASE_ID) {
      reviews(first: 100, after: $after) {
        nodes {
          id
          databaseId
          content(format: RENDERED)
          date
          parentId
          parentDatabaseId
          rating
          author { node { name } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

const TAXONOMY_ARCHIVE_CONFIG: Record<CommerceTaxonomy, {
  field: string;
  idType: string;
  plural: string;
  productFilter: string;
  hasImage: boolean;
}> = {
  category: {
    field: "productCategory",
    idType: "ProductCategoryIdType",
    plural: "productCategories",
    productFilter: "category",
    hasImage: true,
  },
  tag: {
    field: "productTag",
    idType: "ProductTagIdType",
    plural: "productTags",
    productFilter: "tag",
    hasImage: false,
  },
  brand: {
    field: "productBrand",
    idType: "ProductBrandIdType",
    plural: "productBrands",
    productFilter: "productBrand",
    hasImage: true,
  },
};

export function archiveQuery(taxonomy: CommerceTaxonomy): string {
  const { field, idType, plural, productFilter, hasImage } = TAXONOMY_ARCHIVE_CONFIG[taxonomy];
  const image = hasImage ? "image { id sourceUrl altText title }" : "";

  return /* GraphQL */ `
    query StorefrontProductArchive($id: ID!, $idType: ${idType}!, $taxonomySlug: String!, $language: LanguageCodeFilterEnum!, $first: Int!, $after: String) {
      archive: ${field}(id: $id, idType: $idType) {
        ${LOCALIZED_TERM_FIELDS}
        ${image}
        ${taxonomy === "category" ? `children(first: 50, where: { hideEmpty: true }) {
          nodes { ${LOCALIZED_TERM_FIELDS} ${image} }
        }` : ""}
        products(first: $first, after: $after) {
          nodes { ...StorefrontProductListCard }
          pageInfo { hasNextPage endCursor }
        }
        seo { ${TAXONOMY_SEO_FIELDS} }
      }
      localizedProducts: products(first: $first, after: $after, where: { ${productFilter}: $taxonomySlug, language: $language }) {
        nodes { ...StorefrontProductListCard }
        pageInfo { hasNextPage endCursor }
      }
      siblings: ${plural}(first: 50, where: { hideEmpty: true, language: $language }) {
        nodes {
          ${LOCALIZED_TERM_FIELDS}
          ${image}
        }
      }
    }
    ${PRODUCT_LIST_CARD_FRAGMENT}
  `;
}

export function compatibleArchiveQuery(taxonomy: CommerceTaxonomy): string {
  const { field, idType, plural, hasImage } = TAXONOMY_ARCHIVE_CONFIG[taxonomy];
  const image = hasImage ? "image { id sourceUrl altText title }" : "";

  return /* GraphQL */ `
    query StorefrontProductArchiveCompatible($id: ID!, $idType: ${idType}!, $first: Int!, $after: String) {
      archive: ${field}(id: $id, idType: $idType) {
        ${TERM_FIELDS}
        ${image}
        ${taxonomy === "category" ? `children(first: 50, where: { hideEmpty: true }) {
          nodes { ${TERM_FIELDS} ${image} }
        }` : ""}
        products(first: $first, after: $after) {
          nodes { ...StorefrontProductListCard }
          pageInfo { hasNextPage endCursor }
        }
      }
      siblings: ${plural}(first: 50, where: { hideEmpty: true }) {
        nodes {
          ${TERM_FIELDS}
          ${image}
        }
      }
    }
    ${PRODUCT_LIST_CARD_FRAGMENT_WITHOUT_BRANDS}
  `;
}

export function compatibleLocalizedBrandArchiveQuery(): string {
  return /* GraphQL */ `
    query StorefrontProductBrandArchiveLocalizedProducts($id: ID!, $idType: ProductBrandIdType!, $brandSlug: String!, $language: LanguageCodeFilterEnum!, $first: Int!, $after: String) {
      archive: productBrand(id: $id, idType: $idType) {
        ${TERM_FIELDS}
        image { id sourceUrl altText title }
      }
      localizedProducts: products(first: $first, after: $after, where: { productBrand: $brandSlug, language: $language }) {
        nodes { ...StorefrontProductListCard }
        pageInfo { hasNextPage endCursor }
      }
      siblings: productBrands(first: 50, where: { hideEmpty: true }) {
        nodes {
          ${TERM_FIELDS}
          image { id sourceUrl altText title }
        }
      }
    }
    ${PRODUCT_LIST_CARD_FRAGMENT}
  `;
}

export async function getCommerceCatalog(
  languageCode: string,
  backendLanguageCode: string,
  configuredLanguageCodes: readonly string[] = [],
): Promise<CmsCommerceCatalog> {
  const requestedLanguageCode = languageCode.trim().toLowerCase();
  const languageCodeUsed = requestedLanguageCode;
  const preferCoreQueries = shouldPreferUnscopedCommerceQueries(
    STOREFRONT_BACKEND_PROFILE,
    configuredLanguageCodes,
  );
  const storeApiRequest = configuredLanguageCodes.length <= 1
    ? getOptionalStoreApiCatalogProducts("catalog")
    : Promise.resolve({ products: [], incomplete: false });
  const [
    {
      data,
      usesCompatibilityFallback: usesSourceLanguageFallback,
    },
    brandData,
    tagData,
  ] = await Promise.all([
    requestCatalogWithFallback<CatalogResult>(
      graphqlRequest,
      CATALOG_QUERY,
      { language: backendLanguageCode, first: ARCHIVE_BATCH_SIZE, after: null },
      COMPATIBLE_CATALOG_OPERATIONS,
      isMissingProductOptionalFieldSchemaError,
      preferCoreQueries,
      CATALOG_QUERY_WITHOUT_BRANDS,
    ),
    requestCommerceWithFallback<CatalogBrandsResult>(
      graphqlRequest,
      CATALOG_BRANDS_QUERY,
      COMPATIBLE_CATALOG_BRANDS_QUERY,
      { language: backendLanguageCode },
      isMissingProductOptionalFieldSchemaError,
      preferCoreQueries,
    ),
    requestCommerceWithFallback<CatalogTagsResult>(
      graphqlRequest,
      CATALOG_TAGS_QUERY,
      COMPATIBLE_CATALOG_TAGS_QUERY,
      { language: backendLanguageCode },
      isMissingProductOptionalFieldSchemaError,
      preferCoreQueries,
    ),
  ]);
  let firstPage: CatalogResult | null = data;
  const { nodes: graphqlProducts, hasMore } = await fetchArchiveNodesInBatches<RawProductCard>(-1, async (first, after) => {
    const page = firstPage || (await requestCatalogWithFallback<CatalogResult>(
      graphqlRequest,
      CATALOG_QUERY,
      { language: backendLanguageCode, first, after },
      COMPATIBLE_CATALOG_OPERATIONS,
      isMissingProductOptionalFieldSchemaError,
      usesSourceLanguageFallback,
      CATALOG_QUERY_WITHOUT_BRANDS,
    )).data;
    firstPage = null;
    return page.products || { nodes: [], pageInfo: { hasNextPage: false } };
  });
  const storeApiResult = await storeApiRequest;
  const storeApiProducts = storeApiResult.products;
  const graphqlReviews: CmsCommerceReview[] = data.reviews?.nodes.flatMap((review) => {
    const product = review.commentedOn?.node;
    if (
      !product?.title
      || !product.uri
      || !matchesCommerceRouteLanguage(product.uri, requestedLanguageCode, configuredLanguageCodes)
    ) return [];
    return [{
      id: review.id,
      databaseId: review.databaseId,
      author: review.author?.node.name?.trim() || "Anonymous",
      content: htmlToText(review.content || ""),
      date: review.date || "",
      rating: normalizeRating(review.rating),
      productTitle: product.title,
      productUri: product.uri,
    }];
  }) || [];
  const storeApiReviews = graphqlReviews.length
    ? []
    : await getOptionalStoreApiReviews("catalog");
  const graphqlProductKeys = new Set(graphqlProducts.flatMap((product) => [
    product.databaseId ? `id:${product.databaseId}` : "",
    product.slug ? `slug:${product.slug}` : "",
  ]));
  const catalogProducts = [
    ...graphqlProducts,
    ...storeApiProducts.filter((product) =>
      !graphqlProductKeys.has(`id:${product.databaseId}`)
      && !graphqlProductKeys.has(`slug:${product.slug}`),
    ),
  ];

  return {
    requestedLanguageCode,
    languageCode: usesSourceLanguageFallback && configuredLanguageCodes.length > 1 ? COMMERCE_SOURCE_LANGUAGE : languageCodeUsed,
    usesSourceLanguageFallback,
    products: catalogProducts.map(mapProductCard),
    categories: mapCatalogTerms(
      catalogProducts,
      data.productCategories?.nodes,
      usesSourceLanguageFallback ? undefined : languageCodeUsed,
    ),
    tags: mapTerms(tagData?.productTags?.nodes, languageCodeUsed),
    brands: mapCatalogTerms(
      catalogProducts,
      brandData?.productBrands?.nodes,
      usesSourceLanguageFallback ? undefined : languageCodeUsed,
      (product) => product.productBrands?.nodes,
    ),
    reviews: graphqlReviews.length ? graphqlReviews : storeApiReviews.flatMap((review) =>
        review.product_name
        && review.product_permalink
        && matchesCommerceRouteLanguage(
          storefrontPathFromUrl(review.product_permalink, ""),
          requestedLanguageCode,
          configuredLanguageCodes,
        )
          ? [{
              ...mapStoreApiReview(review),
              productTitle: htmlToText(review.product_name),
              productUri: storefrontPathFromUrl(review.product_permalink, ""),
            }]
          : [],
      ).slice(0, 20),
    hasMoreProducts: hasMore,
    ...(storeApiResult.incomplete ? { enrichmentIncomplete: true } : {}),
  };
}

export function mapStoreApiCatalogProduct(product: StoreApiCatalogProduct): RawProductCard {
  const productUri = storefrontPathFromUrl(product.permalink, `/product/${product.slug}/`);
  const images = (product.images || []).flatMap((image) => image.src ? [{
    id: `store-api-media:${image.id}`,
    sourceUrl: image.src,
    altText: image.alt || "",
    title: image.name || "",
  }] : []);
  const mapTerm = (term: NonNullable<StoreApiCatalogProduct["categories"]>[number], base: string): RawTerm => ({
    id: `store-api-term:${term.id}`,
    databaseId: term.id,
    name: term.name,
    slug: term.slug,
    uri: storefrontPathFromUrl(term.link, `/${base}/${term.slug}/`),
  });
  const price = (value?: string) => {
    if (!value) return null;
    const minorUnit = product.prices?.currency_minor_unit ?? 2;
    return `${(Number(value) / (10 ** minorUnit)).toFixed(minorUnit)} ${product.prices?.currency_code || ""}`.trim();
  };

  return {
    __typename: product.type === "variable" ? "VariableProduct" : product.type === "external" ? "ExternalProduct" : "SimpleProduct",
    id: `store-api-product:${product.id}`,
    databaseId: product.id,
    slug: product.slug,
    uri: productUri,
    name: product.name,
    shortDescription: product.short_description || null,
    description: product.description || null,
    engagementRating: {
      average: null,
      count: 0,
      guestCount: 0,
      authoredCount: 0,
      histogram: [0, 0, 0, 0, 0],
    },
    featured: product.featured === true,
    onSale: product.on_sale === true,
    image: images[0] || null,
    galleryImages: { nodes: images.slice(1) },
    productCategories: { nodes: (product.categories || []).map((term) => mapTerm(term, "product-category")) },
    productTags: { nodes: (product.tags || []).map((term) => mapTerm(term, "product-tag")) },
    productBrands: { nodes: (product.brands || []).map((term) => mapTerm(term, "product-brand")) },
    price: price(product.prices?.price),
    regularPrice: price(product.prices?.regular_price),
    salePrice: product.on_sale ? price(product.prices?.sale_price) : null,
    stockStatus: product.is_in_stock === false ? "OUT_OF_STOCK" : "IN_STOCK",
    stockQuantity: product.stock_quantity ?? null,
    variations: null,
  };
}

export function storeApiCatalogUrl(endpoint: string, filter?: { taxonomy: CommerceTaxonomy; id: number }): string {
  const url = new URL(endpoint);
  if (filter) url.searchParams.set(filter.taxonomy, String(filter.id));
  return url.toString();
}

async function getStoreApiCatalogProducts(filter?: { taxonomy: CommerceTaxonomy; id: number }): Promise<RawProductCard[]> {
  const route = "/wc/store/v1/products";
  const availability = await isRestRouteAvailable(route);
  if (availability === false) return [];
  if (availability === null) throw new Error("WooCommerce Store API route discovery is unavailable");
  const endpoint = restUrl(route);
  if (!endpoint) return [];
  const products = await fetchRestArchiveNodes<StoreApiCatalogProduct>(storeApiCatalogUrl(endpoint, filter));
  return products.map(mapStoreApiCatalogProduct);
}

async function getOptionalStoreApiCatalogProducts(context: string): Promise<{ products: RawProductCard[]; incomplete: boolean }> {
  try {
    return { products: await getStoreApiCatalogProducts(), incomplete: false };
  } catch (error) {
    console.warn(
      `[commerce] WooCommerce Store API ${context} enrichment failed; preserving authoritative GraphQL data.`,
      error,
    );
    return { products: [], incomplete: true };
  }
}

async function getOptionalStoreApiReviews(context: string, productId?: number): Promise<StoreApiReview[]> {
  try {
    const route = "/wc/store/v1/products/reviews";
    if (await isRestRouteAvailable(route) !== true) return [];
    const endpoint = restUrl(route);
    if (!endpoint) return [];
    const url = new URL(endpoint);
    if (productId !== undefined) url.searchParams.set("product_id", String(productId));
    const reviews = await fetchRestArchiveNodes<StoreApiReview>(url.toString());
    return productId === undefined ? reviews : reviews.filter((review) => review.product_id === productId);
  } catch (error) {
    console.warn(`[commerce] WooCommerce Store API ${context} reviews unavailable; preserving GraphQL data.`, error);
    return [];
  }
}

function mapStoreApiReview(review: StoreApiReview): ProductReview {
  return {
    id: `store-api-review:${review.id}`,
    databaseId: review.id,
    author: htmlToText(review.reviewer || "") || "Anonymous",
    content: htmlToText(review.review || ""),
    date: review.date_created || "",
    parentId: null,
    parentDatabaseId: null,
    rating: normalizeRating(review.rating),
  };
}

function storefrontPathFromUrl(value: string | undefined, fallback: string): string {
  return backendPathFromUrl(value, fallback);
}

export function matchesCommerceRouteLanguage(
  uri: string,
  languageCode: string,
  configuredLanguageCodes: readonly string[],
): boolean {
  const requestedLanguage = languageCode.trim().toLowerCase();
  const configured = [...new Set(configuredLanguageCodes.map((code) => code.trim().toLowerCase()).filter(Boolean))];
  if (configured.length < 2) return true;

  const firstSegment = uri.split(/[?#]/, 1)[0].split("/").filter(Boolean)[0]?.toLowerCase() || "";
  return requestedLanguage === configured[0]
    ? !configured.slice(1).includes(firstSegment)
    : firstSegment === requestedLanguage;
}

export async function getFeaturedProducts(
  backendLanguageCode: string,
  includeAll = false,
): Promise<CmsProductCard[]> {
  const products: RawProductCard[] = [];
  let after: string | null = null;

  do {
    const preferCoreQueries = shouldPreferCoreGraphqlQueries(STOREFRONT_BACKEND_PROFILE);
    const data: FeaturedProductsResult | null = await requestCommerceWithFallbackChain<FeaturedProductsResult>(
      graphqlRequest,
      preferCoreQueries
        ? [CORE_FEATURED_PRODUCT_QUERY]
        : [
            FEATURED_PRODUCT_QUERY,
            COMPATIBLE_FEATURED_PRODUCT_QUERY,
            CORE_FEATURED_PRODUCT_QUERY,
          ],
      { language: backendLanguageCode, first: includeAll ? 100 : 1, after },
      isMissingProductOptionalFieldSchemaError,
    );
    if (!data?.products) {
      if (!products.length) return [];
      throw new Error("The featured products query returned no data");
    }

    products.push(...data.products.nodes);
    if (!includeAll || !data.products.pageInfo.hasNextPage) break;
    if (!data.products.pageInfo.endCursor) {
      throw new Error("The featured products query returned an incomplete pagination cursor");
    }
    after = data.products.pageInfo.endCursor;
  } while (true);

  return products.map(mapProductCard);
}

export async function getProductBrandDirectory(
  languageCode = COMMERCE_SOURCE_LANGUAGE,
  backendLanguageCode = COMMERCE_SOURCE_LANGUAGE.toUpperCase(),
): Promise<CmsProductTerm[]> {
  const brands: RawTerm[] = [];
  let after: string | null = null;

  do {
    const pageData: ProductBrandDirectoryResult | null = await requestCommerceWithFallback<ProductBrandDirectoryResult>(
      graphqlRequest,
      PRODUCT_BRAND_DIRECTORY_QUERY,
      COMPATIBLE_PRODUCT_BRAND_DIRECTORY_QUERY,
      { after, language: backendLanguageCode },
      isMissingProductOptionalFieldSchemaError,
      shouldPreferCoreGraphqlQueries(STOREFRONT_BACKEND_PROFILE),
    );
    if (!pageData) return [];
    if (!pageData?.productBrands) throw new Error("The product brand directory query returned no data");

    brands.push(...pageData.productBrands.nodes);
    if (!pageData.productBrands.pageInfo.hasNextPage) break;
    if (!pageData.productBrands.pageInfo.endCursor) {
      throw new Error("The product brand directory query returned an incomplete pagination cursor");
    }
    after = pageData.productBrands.pageInfo.endCursor;
  } while (after);

  return mapTerms(brands, languageCode).sort((left, right) => left.name.localeCompare(right.name));
}

/** Accepts either a WooCommerce product slug or a `/product/<slug>/` URI. */
export async function getProductByUriOrSlug(
  identifier: string,
  languageCode = COMMERCE_SOURCE_LANGUAGE,
): Promise<CmsProductDetail | null> {
  const slug = productSlugFromIdentifier(identifier);
  if (!slug) return null;
  const primaryQuery = shouldPreferCoreGraphqlQueries(STOREFRONT_BACKEND_PROFILE)
    ? CORE_PRODUCT_DETAIL_QUERY
    : PRODUCT_DETAIL_QUERY;
  const data = await requestCommerceWithFallbackChain<ProductResult>(
    <T>(query: string, variables?: Record<string, unknown>) =>
      graphqlRequest<T>(query, variables, null, { priority: "interactive" }),
    primaryQuery === CORE_PRODUCT_DETAIL_QUERY
      ? [CORE_PRODUCT_DETAIL_QUERY, CORE_PRODUCT_DETAIL_QUERY_WITHOUT_SHIPPING, COMPATIBLE_PRODUCT_DETAIL_QUERY_WITHOUT_BRANDS]
      : [PRODUCT_DETAIL_QUERY, PRODUCT_DETAIL_QUERY_WITHOUT_SHIPPING, COMPATIBLE_PRODUCT_DETAIL_QUERY, COMPATIBLE_PRODUCT_DETAIL_QUERY_WITHOUT_BRANDS],
    { slug },
    isMissingProductOptionalFieldSchemaError,
  );
  if (!data?.product) return getStoreApiProductDetail(slug, languageCode);

  const product = await loadRemainingProductReviews(data.product);
  const fallbackReviews = product.reviews?.nodes.length
    ? []
    : await getOptionalStoreApiReviews("product", product.databaseId);
  const variations = product.variations?.nodes || [];
  const attributes = mapAttributes(product.attributes?.nodes);
  const card = mapProductCard(product);
  const mainImage = mapImage(product.image);
  const gallery = [
    mainImage,
    ...(product.galleryImages?.nodes.map(mapImage) || []),
    ...variations.map((variation) => mapImage(variation.image)),
  ].filter(
    (image): image is CmsProductImage => image !== null,
  );

  return normalizeProductDetail({
    id: product.id,
    databaseId: product.databaseId,
    name: card.name,
    slug: product.slug || slug,
    uri: product.uri || `/product/${slug}/`,
    languageCode: product.language?.code?.toLowerCase() || languageCode,
    translations:
      product.translations?.flatMap((translation) =>
        translation?.uri && translation.language?.code
          ? [{
              databaseId: translation.databaseId,
              uri: translation.uri,
              languageCode: translation.language.code.toLowerCase(),
            }]
          : [],
      ) || [],
    card,
    shortDescriptionHtml: product.headlessShortDescription || product.shortDescription || "",
    descriptionHtml: product.headlessDescription || product.description || "",
    sku: product.sku || "",
    requiresShipping: product.funkycommerceRequiresShipping ?? null,
    currencyPrices: parseCurrencyPrices(product.currencyPrices),
    gallery: dedupeBy(gallery, ({ id }) => id),
    attributes,
    variationOptions: mapVariationOptions(attributes, variations),
    variationCombos: variations.map((variation) => mapVariationCombo(variation, attributes)),
    categories: mapTerms(product.productCategories?.nodes),
    tags: mapTerms(product.productTags?.nodes),
    brands: mapTerms(product.productBrands?.nodes),
    related: product.related?.nodes.map(mapProductCard) || [],
    upsells: product.upsell?.nodes.map(mapProductCard) || [],
    crossSells: product.crossSell?.nodes.map(mapProductCard) || [],
    reviews:
      product.reviews?.nodes.length ? product.reviews.nodes.map((review) => ({
        id: review.id,
        databaseId: review.databaseId,
        author: review.author?.node.name?.trim() || "Anonymous",
        date: review.date || "",
        content: htmlToText(review.content || ""),
        parentId: review.parentId,
        parentDatabaseId: review.parentDatabaseId,
        rating: normalizeRating(review.rating),
      })) : fallbackReviews.map(mapStoreApiReview),
    seo: mapSeo(product.seo, product.funkycommercePublicRobots),
    externalButtonText: product.buttonText?.trim() || null,
    priceBehavior: normalizeProductPriceBehavior(product.priceBehavior),
  });
}

type SimpleCommerceSnapshot = {
  __typename: "SimpleProduct";
  id: string;
  databaseId: number;
  slug: string | null;
  uri: string | null;
  onSale: boolean | null;
  price: string | null;
  regularPrice: string | null;
  salePrice: string | null;
  stockStatus: string | null;
  stockQuantity: number | null;
  backordersAllowed: boolean | null;
  sku?: string | null;
  currencyPrices?: string | null;
  priceBehavior?: string | null;
  funkycommerceRequiresShipping?: boolean | null;
  upsell?: { nodes?: { databaseId?: number }[] | null } | null;
  crossSell?: { nodes?: { databaseId?: number }[] | null } | null;
};

const SIMPLE_COMMERCE_FIELDS = `
  __typename id databaseId slug uri onSale
  ... on SimpleProduct {
    price regularPrice salePrice stockStatus stockQuantity backordersAllowed
  }
`;

function isMatchingSimpleSnapshot(value: unknown, card: CmsProductCard): value is SimpleCommerceSnapshot {
  if (!value || typeof value !== "object") return false;
  const product = value as Partial<SimpleCommerceSnapshot>;
  const nullableString = (item: unknown) => item === null || typeof item === "string";
  return product.__typename === "SimpleProduct"
    && card.commerceProductType === "simple"
    && product.id === card.id
    && product.databaseId === card.databaseId
    && product.slug === card.slug
    && typeof product.uri === "string"
    && backendPathFromUrl(product.uri, "") === card.uri
    && (product.onSale === null || typeof product.onSale === "boolean")
    && nullableString(product.price)
    && nullableString(product.regularPrice)
    && nullableString(product.salePrice)
    && nullableString(product.stockStatus)
    && (product.stockQuantity === null || typeof product.stockQuantity === "number" && Number.isFinite(product.stockQuantity))
    && (product.backordersAllowed === null || typeof product.backordersAllowed === "boolean")
    && (product.stockStatus === "IN_STOCK" || product.stockStatus === "OUT_OF_STOCK"
      || product.stockStatus === "ON_BACKORDER" || typeof product.stockQuantity === "number"
      || product.backordersAllowed === true);
}

function mergeSimpleCommerce(card: CmsProductCard, live: SimpleCommerceSnapshot): CmsProductCard {
  const mapped = mapProductCard({
    ...live,
    name: card.name,
    shortDescription: null,
    engagementRating: card.engagementRating,
    featured: card.featured ?? false,
    image: null,
    galleryImages: null,
    productCategories: null,
    productTags: null,
    productBrands: null,
  });
  const updated: CmsProductCard = {
    ...card,
    priceLabel: mapped.priceLabel,
    priceAmount: mapped.priceAmount,
    compareAtPriceLabel: mapped.compareAtPriceLabel,
    compareAtPriceAmount: mapped.compareAtPriceAmount,
    priceRangeLabel: undefined,
    badge: mapped.badge,
    stockStatus: mapped.stockStatus,
    stockQuantity: mapped.stockQuantity,
    backordersAllowed: mapped.backordersAllowed,
    inStock: mapped.inStock,
  };
  const fields = [
    "priceLabel", "priceAmount", "compareAtPriceLabel", "compareAtPriceAmount",
    "priceRangeLabel", "badge", "stockStatus", "stockQuantity", "backordersAllowed", "inStock",
  ] as const;
  return fields.every((field) => Object.is(card[field], updated[field])) ? card : updated;
}

type SimpleSnapshotRequester = <T>(query: string, variables: Record<string, unknown>) => Promise<{
  data: T | null;
  errors?: { message: string }[];
}>;

const requestSimpleSnapshot: SimpleSnapshotRequester = (query, variables) =>
  graphqlRequest(query, variables, null, { priority: "interactive" });

function sameProductConnections(
  cached: CmsProductCard[] | undefined,
  live: { nodes?: { databaseId?: number }[] | null } | null | undefined,
): boolean {
  const nodes = live?.nodes;
  if (!Array.isArray(cached) || !Array.isArray(nodes) || cached.length !== nodes.length) return false;
  return cached.every((card, index) =>
    typeof card.databaseId === "number" && Number.isSafeInteger(card.databaseId)
      && card.databaseId > 0 && card.databaseId === nodes[index]?.databaseId);
}

/** Returns null when the seed or backend cannot safely use the lightweight path. */
export async function refreshSimpleProductSnapshot(
  cached: CmsProductDetail,
  identifier: string,
  languageCode: string,
  request: SimpleSnapshotRequester = requestSimpleSnapshot,
): Promise<CmsProductDetail | null> {
  if (!cached?.card || cached.card.commerceProductType !== "simple"
    || cached.id !== cached.card.id
    || cached.databaseId !== cached.card.databaseId
    || typeof cached.uri !== "string"
    || backendPathFromUrl(cached.uri, "") !== cached.card.uri
    || cached.slug !== productSlugFromIdentifier(identifier)
    || typeof cached.languageCode !== "string"
    || cached.languageCode.toLowerCase() !== languageCode.toLowerCase()
    || !Number.isSafeInteger(cached.databaseId) || cached.databaseId <= 0) return null;
  const response = await request<{ product: unknown }>(`
    query StorefrontSimpleProductRefresh($id: ID!) {
      product(id: $id, idType: DATABASE_ID) {
        ${SIMPLE_COMMERCE_FIELDS}
        sku currencyPrices priceBehavior
        upsell(first: 12) { nodes { databaseId } }
        ... on SimpleProduct { crossSell(first: 12) { nodes { databaseId } } }
        ${typeof cached.requiresShipping === "boolean" ? "funkycommerceRequiresShipping" : ""}
      }
    }`, { id: String(cached.databaseId) });
  if (response.errors?.length || !isMatchingSimpleSnapshot(response.data?.product, cached.card)) {
    if (response.errors?.length) console.warn("[commerce] Lightweight product refresh failed; using full query.", response.errors);
    return null;
  }
  const live = response.data.product;
  if (!sameProductConnections(cached.upsells, live.upsell)
    || !sameProductConnections(cached.crossSells, live.crossSell)) return null;
  if (!(live.sku === null || typeof live.sku === "string")
    || !(live.currencyPrices === null || typeof live.currencyPrices === "string")
    || !(live.priceBehavior === null || typeof live.priceBehavior === "string")
    || (typeof cached.requiresShipping === "boolean" && !(live.funkycommerceRequiresShipping === null || typeof live.funkycommerceRequiresShipping === "boolean"))) return null;
  return {
    ...cached,
    card: mergeSimpleCommerce(cached.card, live),
    sku: live.sku || "",
    requiresShipping: typeof live.funkycommerceRequiresShipping === "boolean" ? live.funkycommerceRequiresShipping : null,
    currencyPrices: parseCurrencyPrices(live.currencyPrices),
    priceBehavior: normalizeProductPriceBehavior(live.priceBehavior),
  };
}

/** Refreshes bounded simple-product archive seeds in one query; other archives use the full loader. */
export async function refreshSimpleArchiveSnapshot(
  cached: CmsProductArchive,
  request: SimpleSnapshotRequester = requestSimpleSnapshot,
  expected?: { taxonomy: CommerceTaxonomy; identifier: string; idType: CommerceTaxonomyIdentifierType; languageCode: string },
): Promise<CmsProductArchive | null> {
  if (!cached || !Object.prototype.hasOwnProperty.call(TAXONOMY_ARCHIVE_CONFIG, cached.taxonomy)
    || !cached.id || !Number.isSafeInteger(cached.databaseId) || cached.databaseId <= 0
    || !cached.slug || !cached.uri || cached.hasMoreProducts !== false
    || cached.enrichmentIncomplete
    || !cached.products?.length || cached.products.length > 24
    || cached.products.some((card) => card.commerceProductType !== "simple"
      || !Number.isSafeInteger(card.databaseId) || !card.databaseId || card.databaseId <= 0)
    || new Set(cached.products.map((card) => card.databaseId)).size !== cached.products.length) return null;
  if (expected && (cached.taxonomy !== expected.taxonomy
    || (cached.languageCode !== null && cached.languageCode?.toLowerCase() !== expected.languageCode.toLowerCase())
    || (expected.idType === "URI"
      ? backendPathFromUrl(cached.uri, "") !== normalizeProductTaxonomyIdentifier(expected.identifier).uri
      : cached.slug !== expected.identifier))) return null;
  const variables = { archiveId: cached.slug, ...Object.fromEntries(cached.products.map((card, index) => [`id${index}`, String(card.databaseId)])) };
  const { field } = TAXONOMY_ARCHIVE_CONFIG[cached.taxonomy];
  const declarations = [`$archiveId: ID!`, ...cached.products.map((_, index) => `$id${index}: ID!`)].join(", ");
  const selections = cached.products.map((_, index) =>
    `p${index}: product(id: $id${index}, idType: DATABASE_ID) { ${SIMPLE_COMMERCE_FIELDS} }`).join("\n");
  const response = await request<Record<string, unknown>>(
    `query StorefrontSimpleArchiveRefresh(${declarations}) {
      archive: ${field}(id: $archiveId, idType: SLUG) {
        id databaseId uri
        products(first: 25) { nodes { databaseId } pageInfo { hasNextPage } }
      }
      ${selections}
    }`,
    variables,
  );
  if (response.errors?.length) {
    console.warn("[commerce] Lightweight archive refresh failed; using full query.", response.errors);
    return null;
  }
  const liveArchive = response.data?.archive;
  if (!liveArchive || typeof liveArchive !== "object") return null;
  const term = liveArchive as {
    id?: unknown; databaseId?: unknown; uri?: unknown;
    products?: { nodes?: unknown; pageInfo?: { hasNextPage?: unknown } };
  };
  if (term.id !== cached.id || term.databaseId !== cached.databaseId
    || typeof term.uri !== "string" || backendPathFromUrl(term.uri, "") !== cached.uri
    || !Array.isArray(term.products?.nodes) || term.products?.pageInfo?.hasNextPage !== false
    || term.products.nodes.length !== cached.products.length) return null;
  const memberIds = term.products.nodes.map((node: unknown) =>
    node && typeof node === "object" && "databaseId" in node ? node.databaseId : null);
  if (new Set(memberIds).size !== cached.products.length
    || cached.products.some((card) => !memberIds.includes(card.databaseId))) return null;
  const products: CmsProductCard[] = [];
  for (const [index, card] of cached.products.entries()) {
    const live = response.data?.[`p${index}`];
    if (!isMatchingSimpleSnapshot(live, card)) return null;
    products.push(mergeSimpleCommerce(card, live));
  }
  return { ...cached, products };
}

async function getStoreApiProductCardsByIds(ids: number[] | undefined) {
  const list = (ids ?? []).filter((id) => Number.isInteger(id) && id > 0).slice(0, 12);
  if (!list.length) return [];
  const endpoint = restUrl(`wc/store/v1/products?include=${list.join(",")}&per_page=${list.length}`);
  if (!endpoint) return [];
  try {
    const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
    if (!response.ok) return [];
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) return [];
    const byId = new Map((payload as StoreApiCatalogProduct[]).map((item) => [item.id, item]));
    return list.flatMap((id) => {
      const item = byId.get(id);
      return item ? [mapProductCard(mapStoreApiCatalogProduct(item))] : [];
    });
  } catch {
    return [];
  }
}

async function getStoreApiProductDetail(slug: string, languageCode: string): Promise<CmsProductDetail | null> {
  if (await isRestRouteAvailable("/wc/store/v1/products") !== true) return null;
  const endpoint = restUrl(`wc/store/v1/products?slug=${encodeURIComponent(slug)}&per_page=1`);
  if (!endpoint) return null;
  const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`WooCommerce Store API product fallback failed with status ${response.status}`);
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error("WooCommerce Store API product fallback returned a non-array payload");
  }
  const product = (payload as StoreApiCatalogProduct[])[0];
  if (!product || product.slug !== slug) return null;
  const reviews = product.review_count === 0 ? [] : await getOptionalStoreApiReviews("product", product.id);

  const rawProduct = mapStoreApiCatalogProduct(product);
  const card = mapProductCard(rawProduct);
  const relatedIds = product.extensions?.["funkycommerce/related"];
  const [upsellCards, crossSellCards] = await Promise.all([
    getStoreApiProductCardsByIds(relatedIds?.upsell_ids),
    getStoreApiProductCardsByIds(relatedIds?.cross_sell_ids),
  ]);
  const gallery = [
    rawProduct.image,
    ...(rawProduct.galleryImages?.nodes || []),
  ].map(mapImage).filter((image): image is CmsProductImage => image !== null);
  const attributes: CmsProductAttribute[] = (product.attributes || []).map((attribute) => ({
    id: String(attribute.id),
    name: attribute.taxonomy || attribute.name,
    label: attribute.name,
    options: (attribute.terms || []).map(({ name }) => name),
    variation: attribute.has_variations === true,
    visible: true,
  }));
  const variationPayload = product.type === "variable" ? product.variations || [] : [];
  const variationOptions: ProductVariationOption[] = attributes
    .filter((attribute) => attribute.variation)
    .map((attribute) => ({
      label: attribute.label,
      values: attribute.options,
      ...(Object.keys(Object.fromEntries(attribute.options.flatMap((value) => {
        const color = resolveVariationSwatchColor(attribute.label, value);
        return color ? [[value, color]] : [];
      }))).length
        ? {
            swatches: Object.fromEntries(attribute.options.flatMap((value) => {
              const color = resolveVariationSwatchColor(attribute.label, value);
              return color ? [[value, color]] : [];
            })),
          }
        : {}),
    }));
  const variationCombos: ProductVariationCombo[] = variationPayload.map((variation) => {
    const price = formatStoreApiPrice(variation.prices || product.prices);
    return {
      id: `store-api-variation:${variation.id}`,
      databaseId: variation.id,
      options: Object.fromEntries((variation.attributes || []).map(({ name, value }) => [name, value])),
      priceLabel: price.current,
      priceAmount: parseLocalizedPrice(price.current) ?? undefined,
      compareAtPriceLabel: price.sale && price.regular !== price.current ? price.regular : undefined,
      compareAtPriceAmount: price.sale && price.regular !== price.current
        ? parseLocalizedPrice(price.regular) ?? undefined
        : undefined,
      imageId: variation.image?.id ? String(variation.image.id) : undefined,
      imageUrl: variation.image?.src,
      sku: variation.sku || "",
      inStock:
        variation.backorders_allowed === true
        || variation.is_in_stock === true
        || (variation.is_in_stock === undefined && product.is_in_stock !== false),
      stockQuantity: variation.stock_quantity ?? product.stock_quantity ?? null,
      backordersAllowed: variation.backorders_allowed === true,
    };
  });

  return normalizeProductDetail({
    id: rawProduct.id,
    databaseId: rawProduct.databaseId,
    name: card.name,
    slug: product.slug,
    uri: rawProduct.uri || `/product/${slug}/`,
    languageCode,
    translations: [],
    card,
    shortDescriptionHtml: product.short_description || "",
    descriptionHtml: product.description || "",
    sku: product.sku || "",
    currencyPrices: {},
    gallery,
    attributes,
    variationOptions,
    variationCombos,
    categories: mapTerms(rawProduct.productCategories?.nodes),
    tags: mapTerms(rawProduct.productTags?.nodes),
    brands: mapTerms(rawProduct.productBrands?.nodes),
    related: [],
    upsells: upsellCards,
    crossSells: crossSellCards,
    reviews: reviews.map(mapStoreApiReview),
    seo: mapSeo(null, null),
    externalButtonText: null,
    priceBehavior: normalizeProductPriceBehavior(null),
  });
}

function formatStoreApiPrice(prices: StoreApiCatalogProduct["prices"]): {
  current: string;
  regular: string;
  sale: string;
} {
  const format = (value?: string) => {
    if (!value) return "";
    const minorUnit = prices?.currency_minor_unit ?? 2;
    return `${(Number(value) / (10 ** minorUnit)).toFixed(minorUnit)} ${prices?.currency_code || ""}`.trim();
  };
  return {
    current: format(prices?.price),
    regular: format(prices?.regular_price),
    sale: format(prices?.sale_price),
  };
}

async function loadRemainingProductReviews(product: RawProductDetail): Promise<RawProductDetail> {
  if (!product.reviews) return product;

  const reviews = [...product.reviews.nodes];
  let pageInfo = product.reviews.pageInfo;

  while (pageInfo.hasNextPage) {
    if (!pageInfo.endCursor) {
      throw new Error("The product review query returned an incomplete pagination cursor");
    }
    const { data, errors } = await graphqlRequest<{
      product: Pick<RawProductDetail, "reviews"> | null;
    }>(PRODUCT_REVIEWS_QUERY, {
      id: String(product.databaseId),
      after: pageInfo.endCursor,
    });
    throwQueryErrors(errors, data);
    if (!data?.product?.reviews) {
      throw new Error("The product review pagination query returned no product");
    }

    reviews.push(...data.product.reviews.nodes);
    pageInfo = data.product.reviews.pageInfo;
  }

  return {
    ...product,
    reviews: {
      nodes: reviews,
      pageInfo,
    },
  };
}

function parseCurrencyPrices(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const result: Record<string, number> = {};
      for (const [code, value] of Object.entries(parsed)) {
        const price = typeof value === "number" ? value : parseFloat(String(value));
        if (Number.isFinite(price) && price > 0) {
          result[code.toUpperCase()] = price;
        }
      }
      return result;
    }
  } catch {
    // Fall through to empty map.
  }
  return {};
}

export function normalizeProductDetail(product: CmsProductDetail): CmsProductDetail {
  return {
    ...product,
    translations: product.translations || [],
    currencyPrices: product.currencyPrices || {},
    priceBehavior: normalizeProductPriceBehavior(product.priceBehavior),
    gallery: product.gallery || [],
    attributes: product.attributes || [],
    variationOptions: product.variationOptions || [],
    variationCombos: product.variationCombos || [],
    categories: product.categories || [],
    tags: product.tags || [],
    brands: product.brands || [],
    related: product.related || [],
    upsells: product.upsells || [],
    crossSells: product.crossSells || [],
    reviews: product.reviews || [],
  };
}

const TAXONOMY_FALLBACK_NAME: Record<CommerceTaxonomy, string> = {
  category: "Product category",
  tag: "Product tag",
  brand: "Product brand",
};

export async function getProductArchive(
  taxonomy: CommerceTaxonomy,
  identifier: string,
  idType: CommerceTaxonomyIdentifierType = "URI",
  languageCode = COMMERCE_SOURCE_LANGUAGE,
  backendLanguageCode = COMMERCE_SOURCE_LANGUAGE.toUpperCase(),
  configuredLanguageCodes: readonly string[] = [],
  storeApiTerm?: RawTerm,
): Promise<CmsProductArchive | null> {
  const initialFirst = ARCHIVE_BATCH_SIZE;
  const preferCoreQueries = shouldPreferCoreGraphqlQueries(STOREFRONT_BACKEND_PROFILE);
  const compatibleQuery = compatibleArchiveQuery(taxonomy);
  const scopedQueryWithoutBrands = createProductQueryWithoutBrands(archiveQuery(taxonomy));
  const queries = preferCoreQueries
    ? [compatibleQuery]
    : taxonomy === "brand"
      ? [archiveQuery(taxonomy), scopedQueryWithoutBrands, compatibleLocalizedBrandArchiveQuery(), compatibleQuery]
      : [archiveQuery(taxonomy), scopedQueryWithoutBrands, compatibleQuery];
  const normalizedIdentifier = normalizeProductTaxonomyIdentifier(identifier);
  const identifiers = idType === "URI"
    ? [
        { id: normalizedIdentifier.uri, idType },
        { id: normalizedIdentifier.slug, idType: "SLUG" as const },
        { id: normalizedIdentifier.hierarchicalSlug, idType: "SLUG" as const },
      ]
    : [{ id: identifier, idType }];
  let data: ArchiveResult | null = null;
  let initialData: ArchiveResult | null = null;
  let resolvedQuery: string | null = null;
  let resolvedIdentifier: (typeof identifiers)[number] | null = null;

  for (const candidate of identifiers) {
    let candidateQuery: string | null = null;
    data = await requestCommerceWithFallbackChain<ArchiveResult>(
      async <T>(query: string, variables?: Record<string, unknown>) => {
        candidateQuery = query;
        return graphqlRequest<T>(query, variables, null, { priority: "interactive" });
      },
      queries,
      {
        id: candidate.id,
        idType: candidate.idType,
        brandSlug: productSlugFromIdentifier(identifier),
        taxonomySlug: productSlugFromIdentifier(identifier),
        language: backendLanguageCode,
        first: initialFirst,
        after: null,
      },
      isMissingProductOptionalFieldSchemaError,
    );
    if (!data) break;
    if (data?.archive) {
      initialData = data;
      resolvedQuery = candidateQuery;
      resolvedIdentifier = candidate;
    }
    if (data?.archive) break;
  }
  if (!initialData?.archive || !resolvedQuery || !resolvedIdentifier) {
    return getStoreApiProductArchive(taxonomy, normalizedIdentifier.slug, identifier, languageCode, configuredLanguageCodes, storeApiTerm);
  }

  const loadArchivePage = async (first: number, after: string | null): Promise<ArchiveResult> => {
    const { data, errors } = await graphqlRequest<ArchiveResult>(resolvedQuery, {
      id: resolvedIdentifier.id,
      idType: resolvedIdentifier.idType,
      brandSlug: productSlugFromIdentifier(identifier),
      taxonomySlug: productSlugFromIdentifier(identifier),
      language: backendLanguageCode,
      first,
      after,
    }, null, { priority: "interactive" });
    assertNoCommerceGraphqlErrors(errors);
    if (!data) {
      throw new Error(`The ${taxonomy} archive pagination query returned no data`);
    }
    if (!data.archive) {
      throw new Error(`The ${taxonomy} archive pagination query returned no archive`);
    }
    return data;
  };

  let firstPageData: ArchiveResult | null = initialData;
  const useLocalizedProducts = Boolean(initialData.localizedProducts?.nodes.length);
  const archivePages = fetchArchiveNodesInBatches<RawProductCard>(
    -1,
    async (first, after) => {
      const pageData = firstPageData || await loadArchivePage(first, after);
      firstPageData = null;
      // The archive connection is already scoped to the resolved taxonomy term and
      // avoids walking unrelated products to fill a language-filtered page.
      const archiveProducts = useLocalizedProducts
        ? pageData.localizedProducts
        : pageData.archive?.products;
      return {
        nodes: archiveProducts?.nodes || [],
        pageInfo: archiveProducts?.pageInfo || { hasNextPage: false },
      };
    },
  );

  const enrichment = getStoreApiProductArchive(
      taxonomy,
      normalizedIdentifier.slug,
      identifier,
      languageCode,
      configuredLanguageCodes,
      initialData.archive,
    ).then(
      (archive) => ({ ok: true as const, archive }),
      (error: unknown) => ({ ok: false as const, error }),
    );
  const [{ nodes: products, hasMore }, enrichmentResult] = await Promise.all([
    archivePages,
    enrichment,
  ]);
  const storeApiArchive = enrichmentResult.ok ? enrichmentResult.archive : null;
  const enrichmentIncomplete = !enrichmentResult.ok;
  if (!enrichmentResult.ok) {
    console.warn(
      `[commerce] WooCommerce Store API ${taxonomy} archive enrichment failed; preserving the GraphQL archive.`,
      enrichmentResult.error,
    );
    if (typeof window !== "undefined" && products.length === 0 && (initialData.archive.count || 0) > 0) {
      throw new Error(`The ${taxonomy} archive products could not be loaded from WooCommerce.`, { cause: enrichmentResult.error });
    }
  }
  const productKeys = new Set(products.flatMap((product) => [
    product.databaseId ? `id:${product.databaseId}` : "",
    product.slug ? `slug:${product.slug}` : "",
  ]));
  const mergedProducts = [
    ...products,
    ...(storeApiArchive?.products || []).filter((product) =>
      !productKeys.has(`id:${product.databaseId}`)
      && !productKeys.has(`slug:${product.slug}`),
    ),
  ];
  const archive = initialData.archive;
  const archiveLanguageCode = archive.language?.code?.toLowerCase() || null;
  return {
    taxonomy,
    languageCode: archiveLanguageCode,
    translations:
      archive.translations?.flatMap((translation) =>
        translation?.uri && translation.language?.code
          ? [{
              databaseId: translation.databaseId,
              uri: translation.uri,
              languageCode: translation.language.code.toLowerCase(),
            }]
          : [],
      ) || [],
    id: archive.id,
    databaseId: archive.databaseId,
    name: archive.name?.trim() || TAXONOMY_FALLBACK_NAME[taxonomy],
    slug: archive.slug || "",
    uri: archive.uri || identifier,
    descriptionHtml: archive.description || "",
    count: Math.max(archive.count || 0, mergedProducts.length),
    imageUrl: archive.image?.sourceUrl || null,
    products: mergedProducts.map((product) => "commerceProductType" in product ? product : mapProductCard(product)),
    hasMoreProducts: hasMore,
    siblings: mapTerms(initialData.siblings?.nodes, archiveLanguageCode || languageCode.trim().toLowerCase()),
    children: mapTerms(archive.children?.nodes, archiveLanguageCode || languageCode.trim().toLowerCase()),
    seo: mapTaxonomySeo(archive.seo || null),
    ...(enrichmentIncomplete ? { enrichmentIncomplete: true } : {}),
  };
}

async function getStoreApiProductArchive(
  taxonomy: CommerceTaxonomy,
  slug: string,
  identifier: string,
  languageCode: string,
  configuredLanguageCodes: readonly string[],
  archive?: RawTerm,
): Promise<CmsProductArchive | null> {
  const termId = Number.isSafeInteger(archive?.databaseId) && (archive?.databaseId ?? 0) > 0
    ? archive?.databaseId
    : undefined;
  const products = await getStoreApiCatalogProducts(termId !== undefined ? { taxonomy, id: termId } : undefined);
  const termKey = taxonomy === "category" ? "productCategories" : taxonomy === "tag" ? "productTags" : "productBrands";
  const matchingProducts = products.filter((product) =>
    (taxonomy === "category" && termId !== undefined || product[termKey]?.nodes.some((term) => term.slug === slug))
    && matchesCommerceRouteLanguage(product.uri || "", languageCode, configuredLanguageCodes),
  );
  const term = (termId !== undefined ? archive : undefined) || matchingProducts
    .flatMap((product) => product[termKey]?.nodes || [])
    .find((candidate) => candidate.slug === slug);
  if (!term) return null;
  return {
    taxonomy,
    languageCode,
    translations: [],
    id: term.id,
    databaseId: term.databaseId,
    name: term.name || TAXONOMY_FALLBACK_NAME[taxonomy],
    slug,
    uri: term.uri || identifier,
    descriptionHtml: "",
    count: matchingProducts.length,
    imageUrl: null,
    products: matchingProducts.map(mapProductCard),
    hasMoreProducts: false,
    siblings: [],
    children: [],
    seo: mapTaxonomySeo(null),
  };
}

export function getProductCategoryArchive(
  identifier: string,
  idType: CommerceTaxonomyIdentifierType = "URI",
  languageCode?: string,
  backendLanguageCode?: string,
): Promise<CmsProductArchive | null> {
  return getProductArchive("category", identifier, idType, languageCode, backendLanguageCode);
}

export function getProductTagArchive(
  identifier: string,
  idType: CommerceTaxonomyIdentifierType = "URI",
  languageCode?: string,
  backendLanguageCode?: string,
): Promise<CmsProductArchive | null> {
  return getProductArchive("tag", identifier, idType, languageCode, backendLanguageCode);
}

export function getProductBrandArchive(
  identifier: string,
  idType: CommerceTaxonomyIdentifierType = "URI",
  languageCode?: string,
  backendLanguageCode?: string,
): Promise<CmsProductArchive | null> {
  return getProductArchive("brand", identifier, idType, languageCode, backendLanguageCode);
}

export function mapProductCard(product: RawProductCard): CmsProductCard {
  const commerceProductType = resolveCommerceProductType(product.__typename);
  const variations = product.variations?.nodes || [];
  const variableStock = variations.length
    ? deriveVariationStock(variations)
    : {
        stockStatus: product.stockStatus || null,
        stockQuantity: product.stockQuantity ?? null,
      };
  const stockStatus = commerceProductType === "variable" ? variableStock.stockStatus : product.stockStatus || null;
  const stockQuantity = commerceProductType === "variable" ? variableStock.stockQuantity : product.stockQuantity ?? null;
  const price = decodePrice(product.salePrice || product.price || product.regularPrice || "");
  const regularPrice = decodePrice(product.regularPrice || "");
  const priceAmount = parseLocalizedPrice(price) ?? undefined;
  const regularPriceAmount = parseLocalizedPrice(regularPrice) ?? undefined;
  const imageUrls = product.galleryImages?.nodes.flatMap((image) => image.sourceUrl ? [image.sourceUrl] : []) || [];
  const category = product.productCategories?.nodes.find((term) => term.name);
  const brand = product.productBrands?.nodes.find((term) => term.name);
  const engagementRating = mapPublicEngagementRating(product.engagementRating);

  return {
    id: product.id,
    databaseId: product.databaseId,
    featured: product.featured === true,
    href: backendPathFromUrl(product.uri || undefined, product.slug ? `/product/${product.slug}/` : ""),
    slug: product.slug || "",
    uri: backendPathFromUrl(product.uri || undefined, product.slug ? `/product/${product.slug}/` : ""),
    categorySlugs: product.productCategories?.nodes.flatMap((term) => term.slug ? [term.slug] : []) || [],
    tagSlugs: product.productTags?.nodes.flatMap((term) => term.slug ? [term.slug] : []) || [],
    brandSlugs: product.productBrands?.nodes.flatMap((term) => term.slug ? [term.slug] : []) || [],
    name: normalizeDisplayLabel(product.name || "").trim() || "Untitled product",
    subtitle: htmlToText(product.shortDescription || "") || undefined,
    longDescription: htmlToText(product.description || "") || undefined,
    imageUrl: product.image?.sourceUrl || undefined,
    gallery: imageUrls.length ? imageUrls : undefined,
    brand: brand?.name || undefined,
    brandHref: brand?.uri || undefined,
    category: category?.name ? normalizeDisplayLabel(category.name) : undefined,
    categoryNames: product.productCategories?.nodes.flatMap((term) => term.name ? [normalizeDisplayLabel(term.name)] : []) || [],
    categoryHref: category?.uri || undefined,
    priceLabel: price,
    priceAmount,
    compareAtPriceLabel: product.salePrice && regularPrice && regularPrice !== price ? regularPrice : undefined,
    compareAtPriceAmount: product.salePrice && regularPriceAmount !== priceAmount ? regularPriceAmount : undefined,
    priceRangeLabel: commerceProductType === "variable" ? price || undefined : undefined,
    rating: engagementRating.average ?? undefined,
    reviewCount: engagementRating.count,
    engagementRating,
    badge: product.onSale ? "Sale" : undefined,
    isNew: false,
    productType: commerceProductType,
    externalUrl: commerceProductType === "external" ? product.externalUrl || undefined : undefined,
    variationOptions:
      commerceProductType === "variable"
        ? mapCardVariationOptions(product.variations?.nodes || [], product.image, product.galleryImages?.nodes || [])
        : undefined,
    variations:
      commerceProductType === "variable"
        ? variations.map((variation) => {
            const priceLabel = decodePrice(variation.salePrice || variation.price || variation.regularPrice || "");
            const regularPriceLabel = decodePrice(variation.regularPrice || "");
            const variationPriceAmount = parseLocalizedPrice(priceLabel) ?? undefined;
            const variationRegularPriceAmount = parseLocalizedPrice(regularPriceLabel) ?? undefined;
            return {
              id: variation.id,
              databaseId: variation.databaseId,
              attributes: Object.fromEntries(
                variation.attributes?.nodes.flatMap((attribute) => {
                  const label = attribute.label || attribute.name;
                  return label && attribute.value ? [[label, attribute.value]] : [];
                }) || [],
              ),
              priceLabel,
              priceAmount: variationPriceAmount,
              compareAtPriceLabel:
                variation.salePrice && regularPriceLabel && regularPriceLabel !== priceLabel
                  ? regularPriceLabel
                  : undefined,
              compareAtPriceAmount:
                variation.salePrice && variationRegularPriceAmount !== variationPriceAmount
                  ? variationRegularPriceAmount
                  : undefined,
              imageUrl: variation.image?.sourceUrl || undefined,
              sku: variation.sku || undefined,
              inStock:
                variation.backordersAllowed === true ||
                variation.stockStatus === "IN_STOCK" ||
                (variation.stockQuantity !== null && variation.stockQuantity > 0),
              stockQuantity: variation.stockQuantity,
              backordersAllowed: variation.backordersAllowed === true,
            };
          })
        : undefined,
    commerceProductType,
    stockStatus,
    stockQuantity,
    backordersAllowed: product.backordersAllowed === true,
    inStock:
      product.backordersAllowed === true
        ? true
        : stockStatus === null && stockQuantity === null
        ? true
        : stockStatus === "IN_STOCK" || (stockQuantity !== null && stockQuantity > 0),
  };
}

function deriveVariationStock(variations: RawVariation[]): {
  stockStatus: string | null;
  stockQuantity: number | null;
} {
  if (!variations.length) return { stockStatus: null, stockQuantity: null };
  const purchasable = variations.filter((variation) =>
    variation.backordersAllowed === true
    || variation.stockStatus === "IN_STOCK"
    || (variation.stockQuantity !== null && variation.stockQuantity > 0),
  );
  const quantities = variations.flatMap((variation) =>
    variation.stockQuantity === null ? [] : [variation.stockQuantity],
  );
  return {
    stockStatus: purchasable.length ? "IN_STOCK" : "OUT_OF_STOCK",
    stockQuantity: quantities.length ? quantities.reduce((total, quantity) => total + quantity, 0) : null,
  };
}

function mapAttributes(attributes: RawAttribute[] | undefined): CmsProductAttribute[] {
  return (attributes || []).map((attribute) => ({
    id: attribute.id,
    name: attribute.name || "",
    label: attribute.label || attribute.name || "",
    options: attribute.options?.filter((option): option is string => Boolean(option)) || [],
    variation: attribute.variation || false,
    visible: attribute.visible || false,
  }));
}

function mapVariationOptions(
  attributes: CmsProductAttribute[],
  variations: RawVariation[],
): ProductVariationOption[] {
  const variationValues = new Map<string, Set<string>>();
  variations.forEach((variation) => {
    variation.attributes?.nodes.forEach((attribute) => {
      const label = canonicalAttributeLabel(attribute.name, attribute.label, attributes);
      if (!label || !attribute.value) return;
      const values = variationValues.get(label) || new Set<string>();
      values.add(attribute.value);
      variationValues.set(label, values);
    });
  });

  const options = attributes
    .filter((attribute) => attribute.variation)
    .map((attribute) => {
      const label = attribute.label || attribute.name;
      const values = attribute.options.length
        ? attribute.options
        : [...(variationValues.get(label) || [])];
      const swatches = Object.fromEntries(
        values.flatMap((value) => {
          const color = resolveVariationSwatchColor(label, value);
          return color ? [[value, color]] : [];
        }),
      );
      return { label, values, ...(Object.keys(swatches).length ? { swatches } : {}) };
    })
    .filter((attribute) => attribute.label && attribute.values.length);
  if (options.length) return options;
  return [...variationValues].map(([label, optionValues]) => {
    const values = [...optionValues];
    const swatches = Object.fromEntries(
      values.flatMap((value) => {
        const color = resolveVariationSwatchColor(label, value);
        return color ? [[value, color]] : [];
      }),
    );
    return { label, values, ...(Object.keys(swatches).length ? { swatches } : {}) };
  });
}

function mapVariationCombo(
  variation: RawVariation,
  attributes: CmsProductAttribute[],
): ProductVariationCombo {
  const price = decodePrice(variation.salePrice || variation.price || variation.regularPrice || "");
  const regularPrice = decodePrice(variation.regularPrice || "");
  const priceAmount = parseLocalizedPrice(price) ?? undefined;
  const regularPriceAmount = parseLocalizedPrice(regularPrice) ?? undefined;
  return {
    id: variation.id,
    databaseId: variation.databaseId,
    options: Object.fromEntries(
      variation.attributes?.nodes.flatMap((attribute) => {
        const label = canonicalAttributeLabel(attribute.name, attribute.label, attributes);
        return label && attribute.value ? [[label, attribute.value]] : [];
      }) || [],
    ),
    priceLabel: price,
    priceAmount,
    compareAtPriceLabel:
      variation.salePrice && regularPrice && regularPrice !== price ? regularPrice : undefined,
    compareAtPriceAmount:
      variation.salePrice && regularPriceAmount !== priceAmount ? regularPriceAmount : undefined,
    imageId: variation.image?.sourceUrl ? variation.image.id : undefined,
    imageUrl: variation.image?.sourceUrl || undefined,
    sku: variation.sku || "",
    inStock:
      variation.stockStatus === "IN_STOCK" ||
      (variation.stockQuantity !== null && variation.stockQuantity > 0),
    stockQuantity: variation.stockQuantity,
    backordersAllowed: variation.backordersAllowed === true,
  };
}

function canonicalAttributeLabel(
  name: string | null,
  label: string | null,
  attributes: CmsProductAttribute[],
): string | null {
  const key = (name || label)?.toLocaleLowerCase();
  const definition = attributes.find((attribute) =>
    attribute.name.toLocaleLowerCase() === key || attribute.label.toLocaleLowerCase() === key,
  );
  return definition?.label || label || name;
}

function mapCardVariationOptions(
  variations: RawVariation[],
  mainImage: RawImage | null,
  gallery: RawImage[],
): NonNullable<ProductCardData["variationOptions"]> {
  const images = [mainImage, ...gallery];
  const values = new Map<string, Map<string, number | undefined>>();
  variations.forEach((variation) => {
    variation.attributes?.nodes.forEach((attribute) => {
      const label = attribute.label || attribute.name;
      if (!label || !attribute.value) return;
      const imageIndex = variation.image?.sourceUrl
        ? images.findIndex((image) => image?.sourceUrl === variation.image?.sourceUrl)
        : -1;
      const option = values.get(label) || new Map<string, number | undefined>();
      if (!option.has(attribute.value)) option.set(attribute.value, imageIndex >= 0 ? imageIndex : undefined);
      values.set(label, option);
    });
  });
  return [...values].map(([label, optionValues]) => ({
    label,
    values: [...optionValues].map(([value, imageIndex]) => {
      const swatchColor = resolveVariationSwatchColor(label, value);
      return {
        label: value,
        ...(swatchColor ? { swatchColor } : {}),
        ...(imageIndex === undefined ? {} : { imageIndex }),
      };
    }),
  }));
}

export function mapTerms(terms: RawTerm[] | undefined, languageCode?: string): CmsProductTerm[] {
  return mapLocalizedTerms(terms, languageCode);
}

export function mapCatalogTerms(
  products: RawProductCard[] | undefined,
  listingTerms: RawTerm[] | undefined,
  languageCode?: string,
  termsOf: (product: RawProductCard) => RawTerm[] | undefined = (product) => product.productCategories?.nodes,
): CmsProductTerm[] {
  return mapLocalizedCatalogTerms(
    products,
    listingTerms,
    languageCode,
    termsOf,
  );
}

function mapImage(image: RawImage | null): CmsProductImage | null {
  if (!image?.sourceUrl) return null;
  return {
    id: image.id,
    sourceUrl: image.sourceUrl,
    altText: image.altText || "",
    title: image.title || "",
  };
}

function mapTaxonomySeo(seo: RawTaxonomySeo | null): CmsPageSeo {
  if (!seo) return { ...mapSeo(null), robots: "index, follow" };
  const { schema: _schema, ...common } = seo;
  return { ...mapSeo({ ...common, schema: null }), robots: "index, follow" };
}

function productSlugFromIdentifier(identifier: string): string {
  const clean = identifier.trim().split(/[?#]/, 1)[0].replace(/^https?:\/\/[^/]+/i, "");
  const parts = clean.split("/").filter(Boolean);
  const productIndex = parts.lastIndexOf("product");
  const value = (productIndex >= 0 ? parts[productIndex + 1] : parts[parts.length - 1]) || "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function normalizeProductTaxonomyIdentifier(identifier: string): {
    uri: string;
    hierarchicalSlug: string;
    slug: string;
  } {
    const clean = identifier.trim().split(/[?#]/, 1)[0].replace(/^https?:\/\/[^/]+/i, "");
    const decoded = clean.split("/").filter(Boolean).map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
    const uri = `/${decoded.map(encodeURIComponent).join("/")}/`;
    const slug = decoded[decoded.length - 1] || "";
    const taxonomyBaseIndex = decoded.findIndex((part) =>
      /^(?:product-category|pro-cat|product-tag|product-brand)$/i.test(part),
    );
    const hierarchy = taxonomyBaseIndex >= 0 ? decoded.slice(taxonomyBaseIndex + 1) : decoded;
    return { uri, hierarchicalSlug: hierarchy.join("/"), slug };
}

function decodePrice(value: string): string {
  return decodeHtmlEntities(value).replace(/<[^>]*>/g, "").trim();
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    apos: "'",
    euro: "€",
    gt: ">",
    hellip: "…",
    laquo: "«",
    lt: "<",
    nbsp: "\u00a0",
    ndash: "–",
    pound: "£",
    quot: "\"",
    raquo: "»",
    times: "×",
  };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === "#") {
      const point = Number.parseInt(code[1].toLowerCase() === "x" ? code.slice(2) : code.slice(1), code[1].toLowerCase() === "x" ? 16 : 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
    }
    return named[code.toLowerCase()] ?? entity;
  });
}

function htmlToText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function normalizeRating(rating: number | null): number | undefined {
  return rating && rating >= 1 && rating <= 5 ? rating : undefined;
}

/** WPGraphQL can return `errors` alongside otherwise-usable `data` — e.g. a single
 * broken relation (a stale Polylang translation link, in production) fails resolution
 * for just that one field while the rest of the response (the product itself, its
 * brand, etc.) resolves fine. Per the GraphQL spec, `errors` doesn't mean the whole
 * response is unusable, so only treat it as fatal when there's no data to fall back
 * on — otherwise a single unrelated field failing would take down the entire page. */
function throwQueryErrors(errors: { message: string }[] | undefined, data: unknown): void {
  if (data != null) return;
  if (errors?.length) throw new Error(errors.map(({ message }) => message).join("; "));
}

function dedupeBy<T>(values: T[], key: (value: T) => string): T[] {
  return [...new Map(values.map((value) => [key(value), value])).values()];
}
