const ROUTE_IMAGE_FRAGMENT = `
  fragment StorefrontRouteImage on MediaItem {
    sourceUrl
    altText
    mimeType
    mediaDetails { width height }
  }
`;

const POST_TYPE_SEO_FRAGMENT = `
  fragment StorefrontPostTypeRouteSeo on PostTypeSEO {
    breadcrumbs { text url }
    canonical
    focuskw
    metaDesc
    metaKeywords
    metaRobotsNofollow
    metaRobotsNoindex
    opengraphAuthor
    opengraphDescription
    opengraphImage { ...StorefrontRouteImage }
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
    twitterImage { ...StorefrontRouteImage }
    twitterTitle
  }
`;

const TAXONOMY_SEO_FRAGMENT = `
  fragment StorefrontTaxonomyRouteSeo on TaxonomySEO {
    breadcrumbs { text url }
    canonical
    focuskw
    metaDesc
    metaKeywords
    metaRobotsNofollow
    metaRobotsNoindex
    opengraphAuthor
    opengraphDescription
    opengraphImage { ...StorefrontRouteImage }
    opengraphModifiedTime
    opengraphPublishedTime
    opengraphPublisher
    opengraphSiteName
    opengraphTitle
    opengraphType
    opengraphUrl
    title
    twitterDescription
    twitterImage { ...StorefrontRouteImage }
    twitterTitle
  }
`;

const USER_SEO_FIELDS = `
  seo {
    canonical
    metaDesc
    metaRobotsNofollow
    metaRobotsNoindex
    opengraphDescription
    opengraphImage { ...StorefrontRouteImage }
    opengraphTitle
    schema { articleType pageType }
    title
    twitterDescription
    twitterImage { ...StorefrontRouteImage }
    twitterTitle
  }
`;

export function buildConfiguredFrontPageQuery({
  multilingual = false,
  publicRobots = false,
  specialPages = false,
  shopPages = false,
  translations = multilingual,
  seo = false,
} = {}) {
  const languageFields = multilingual
    ? "language { code }\n      translations { databaseId uri language { code } }"
    : translations ? "translations { databaseId uri }" : "";

  return `
    query StorefrontConfiguredFrontPage($databaseId: ID!) {
      page(id: $databaseId, idType: DATABASE_ID) {
        uri
        __typename
        date
        modified
        title
        id
        databaseId
        slug
        isFrontPage
        isPrivacyPage
        ${shopPages ? "isShopPage" : ""}
        ${specialPages ? "isTermsPage" : ""}
        content(format: RENDERED)
        headlessContent
        headlessShortcodes
        ${publicRobots ? "funkycommercePublicRobots { noindex nofollow }" : ""}
        ${languageFields}
        ${seo ? "seo { ...StorefrontPostTypeRouteSeo }" : ""}
        featuredImage { node { ...StorefrontRouteImage } }
      }
    }
    ${ROUTE_IMAGE_FRAGMENT}
    ${seo ? POST_TYPE_SEO_FRAGMENT : ""}
  `;
}

export function buildRoutesQuery({
  connections = ["contentNodes", "terms", "users"],
  commerce = false,
  multilingual = false,
  publicRobots = false,
  specialPages = false,
  shopPages = false,
  translations = multilingual,
  seo = false,
  communityLanguage = true,
} = {}) {
  const selectedConnections = new Set(connections);
  const variables = [
    selectedConnections.has("contentNodes") ? "$contentAfter: String" : "",
    selectedConnections.has("terms") ? "$termAfter: String" : "",
    selectedConnections.has("users") ? "$userAfter: String" : "",
  ].filter(Boolean).join(", ");
  const publicRobotsField = publicRobots
    ? "funkycommercePublicRobots { noindex nofollow }"
    : "";
  const productLanguageFragments = commerce && multilingual
    ? `
        ... on ExternalProduct { language { code } }
        ... on GroupProduct { language { code } }
        ... on SimpleProduct { language { code } }
        ... on VariableProduct { language { code } }
      `
    : "";
  const productFields = commerce
    ? `
        ... on Product {
          image { ...StorefrontRouteImage }
        }
        ${productLanguageFragments}
      `
    : "";
  const pageFields = `
        ... on Page {
          id
          databaseId
          slug
          isFrontPage
          isPrivacyPage
          ${shopPages ? "isShopPage" : ""}
          ${specialPages ? "isTermsPage" : ""}
          content(format: RENDERED)
          headlessContent
          headlessShortcodes
          ${multilingual
    ? "language { code }\n          translations { databaseId uri language { code } }"
    : translations ? "translations { databaseId uri }" : ""}
        }
  `;
  const coreLanguageFields = multilingual
    ? `
        ${communityLanguage ? "... on CommunityPost { language { code } }" : ""}
        ... on Post { language { code } }
      `
    : "";
  const taxonomySeoFields = seo
    ? `
        ... on Category { seo { ...StorefrontTaxonomyRouteSeo } }
        ... on Tag { seo { ...StorefrontTaxonomyRouteSeo } }
        ${commerce
    ? `
        ... on ProductBrand { seo { ...StorefrontTaxonomyRouteSeo } }
        ... on ProductCategory { seo { ...StorefrontTaxonomyRouteSeo } }
        ... on ProductTag { seo { ...StorefrontTaxonomyRouteSeo } }
      `
    : ""}
      `
    : "";
  const productTaxonomyFields = commerce
    ? `
        ... on ProductCategory {
          image { ...StorefrontRouteImage }
        }
      `
    : "";
  const usesImageFragment = selectedConnections.has("contentNodes")
    || (selectedConnections.has("terms") && (commerce || seo))
    || (selectedConnections.has("users") && seo);

  return `
    query StorefrontBuildRoutes(${variables}) {
      readingSettings {
        showOnFront
        pageOnFront
      }
      ${selectedConnections.has("contentNodes") ? `contentNodes(first: 25, after: $contentAfter) {
        nodes {
          uri
          __typename
          ... on ContentNode {
            date
            modified
            ${publicRobotsField}
            ${seo ? "seo { ...StorefrontPostTypeRouteSeo }" : ""}
          }
          ... on NodeWithTitle {
            title
          }
          ... on NodeWithFeaturedImage {
            featuredImage { node { ...StorefrontRouteImage } }
          }
          ${productFields}
          ${pageFields}
          ... on Post { headlessContent }
          ${coreLanguageFields}
        }
        pageInfo { hasNextPage endCursor }
      }` : ""}
      ${selectedConnections.has("terms") ? `terms(first: 25, after: $termAfter) {
        nodes {
          uri
          __typename
          name
          ${taxonomySeoFields}
          ${productTaxonomyFields}
        }
        pageInfo { hasNextPage endCursor }
      }` : ""}
      ${selectedConnections.has("users") ? `users(first: 25, after: $userAfter) {
        nodes {
          uri
          name
          ${seo ? USER_SEO_FIELDS : ""}
        }
        pageInfo { hasNextPage endCursor }
      }` : ""}
    }
    ${usesImageFragment ? ROUTE_IMAGE_FRAGMENT : ""}
    ${seo && selectedConnections.has("contentNodes") ? POST_TYPE_SEO_FRAGMENT : ""}
    ${seo && selectedConnections.has("terms") ? TAXONOMY_SEO_FRAGMENT : ""}
  `;
}

export function buildCoreRoutesQuery({
  connections = ["pages", "posts", "categories", "tags", "users"],
  multilingual = false,
  publicRobots = false,
  specialPages = false,
  shopPages = false,
  translations = multilingual,
  seo = false,
} = {}) {
  const selectedConnections = new Set(connections);
  const variables = [
    selectedConnections.has("pages") ? "$pageAfter: String" : "",
    selectedConnections.has("posts") ? "$postAfter: String" : "",
    selectedConnections.has("categories") ? "$categoryAfter: String" : "",
    selectedConnections.has("tags") ? "$tagAfter: String" : "",
    selectedConnections.has("users") ? "$userAfter: String" : "",
  ].filter(Boolean).join(", ");
  const languageField = multilingual ? "language { code }" : "";
  const pageLanguageFields = multilingual
    ? "language { code }\n          translations { databaseId uri }"
    : translations ? "translations { databaseId uri }" : "";
  const postSeoField = seo ? "seo { ...StorefrontPostTypeRouteSeo }" : "";
  const publicRobotsField = publicRobots
    ? "funkycommercePublicRobots { noindex nofollow }"
    : "";
  const taxonomySeoField = seo ? "seo { ...StorefrontTaxonomyRouteSeo }" : "";
  const usesImageFragment = selectedConnections.has("pages")
    || selectedConnections.has("posts")
    || (seo && (
      selectedConnections.has("categories")
      || selectedConnections.has("tags")
      || selectedConnections.has("users")
    ));
  const usesPostTypeSeoFragment = seo
    && (selectedConnections.has("pages") || selectedConnections.has("posts"));
  const usesTaxonomySeoFragment = seo
    && (selectedConnections.has("categories") || selectedConnections.has("tags"));

  return `
    query StorefrontCoreBuildRoutes(${variables}) {
      readingSettings {
        showOnFront
        pageOnFront
      }
      ${selectedConnections.has("pages") ? `pages(first: 25, after: $pageAfter) {
        nodes {
          uri
          __typename
          date
          modified
          title
          id
          databaseId
          slug
          isFrontPage
          isPrivacyPage
          ${shopPages ? "isShopPage" : ""}
          ${specialPages ? "isTermsPage" : ""}
          content(format: RENDERED)
          headlessContent
          headlessShortcodes
          ${publicRobotsField}
          ${multilingual
    ? "language { code }\n          translations { databaseId uri language { code } }"
    : pageLanguageFields}
          ${postSeoField}
          featuredImage { node { ...StorefrontRouteImage } }
        }
        pageInfo { hasNextPage endCursor }
      }` : ""}
      ${selectedConnections.has("posts") ? `posts(first: 25, after: $postAfter) {
        nodes {
          uri
          __typename
          date
          modified
          title
          headlessContent
          ${publicRobotsField}
          ${languageField}
          ${postSeoField}
          featuredImage { node { ...StorefrontRouteImage } }
        }
        pageInfo { hasNextPage endCursor }
      }` : ""}
      ${selectedConnections.has("categories") ? `categories(first: 25, after: $categoryAfter) {
        nodes {
          uri
          __typename
          name
          ${taxonomySeoField}
        }
        pageInfo { hasNextPage endCursor }
      }` : ""}
      ${selectedConnections.has("tags") ? `tags(first: 25, after: $tagAfter) {
        nodes {
          uri
          __typename
          name
          ${taxonomySeoField}
        }
        pageInfo { hasNextPage endCursor }
      }` : ""}
      ${selectedConnections.has("users") ? `users(first: 25, after: $userAfter) {
        nodes {
          uri
          name
          ${seo ? USER_SEO_FIELDS : ""}
        }
        pageInfo { hasNextPage endCursor }
      }` : ""}
    }
    ${usesImageFragment ? ROUTE_IMAGE_FRAGMENT : ""}
    ${usesPostTypeSeoFragment ? POST_TYPE_SEO_FRAGMENT : ""}
    ${usesTaxonomySeoFragment ? TAXONOMY_SEO_FRAGMENT : ""}
  `;
}
