import type { PostCardData } from "@funky/ui";
import {
  BACKEND_BASE_URL,
  BACKEND_ORIGIN,
  backendPathFromUrl,
  graphqlRequest,
  STOREFRONT_BACKEND_PROFILE,
  type GraphqlResponse,
} from "@funky/sdk";
import { requestGraphqlWithCompatibility } from "./graphqlFieldFallback.ts";
import { BLOG_DATA_COMPATIBILITY_RULES } from "./blogGraphqlCompatibility.ts";
import {
  BLOG_POST_CARD_FIELDS,
  mapBlogPost,
  type RawBlogPost,
  type RawBlogTerm,
} from "./postArchives.ts";
import {
  createCoreBlogQuery,
  shouldPreferCoreGraphqlQueries,
} from "./profileGraphqlCompatibility.ts";
import { filterLocalizedBlogNodes } from "./blogLocalization.ts";
import { htmlToPlainText } from "./htmlText.ts";
import { ARCHIVE_BATCH_SIZE, fetchArchiveNodesInBatches } from "./archiveSettings.ts";
import { getLocalizedAuthorBios } from "./localizedAuthorBios.ts";

export type CmsBlogTerm = {
  id: string;
  name: string;
  slug: string;
  uri: string;
  count: number;
  description: string;
};

export type CmsBlogAuthor = {
  id: string;
  name: string;
  slug: string;
  uri: string | null;
  bio: string;
  avatarUrl: string | null;
  postCount: number;
};

export type CmsBlogComment = {
  id: string;
  author: string;
  content: string;
  date: string;
  rating?: number;
  postTitle: string;
  postUri: string;
};

export type CmsBlogData = {
  posts: PostCardData[];
  categories: CmsBlogTerm[];
  tags: CmsBlogTerm[];
  authors: CmsBlogAuthor[];
  comments: CmsBlogComment[];
  hasMorePosts: boolean;
};

type RawBlogListingTerm = RawBlogTerm & {
  count: number | null;
  description: string | null;
};

type RestBlogListingTerm = {
  id: number;
  name: string;
  slug: string;
  link: string;
  count: number;
  description: { rendered?: string } | string;
};

type BlogDataResult = {
  posts: {
    nodes: RawBlogPost[];
    pageInfo: { hasNextPage: boolean; endCursor?: string | null };
  } | null;
  categories: { nodes: RawBlogListingTerm[] } | null;
  tags: { nodes: RawBlogListingTerm[] } | null;
  comments: {
    nodes: {
      id: string;
      content: string | null;
      date: string | null;
      rating: number | null;
      author: { node: { name: string | null } } | null;
      commentedOn: {
        node: {
          title: string | null;
          uri: string | null;
          language: { code: string | null } | null;
        } | null;
      } | null;
    }[];
  } | null;
};

type BlogSummaryDataResult = Pick<BlogDataResult, "posts">;

type BlogAuthorDirectoryResult = {
  posts: {
    nodes: RawBlogPost[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  } | null;
};

const BLOG_DATA_QUERY = /* GraphQL */ `
  query StorefrontBlogData($language: LanguageCodeFilterEnum!, $first: Int = 100, $after: String) {
    posts(first: $first, after: $after, where: { language: $language }) {
      ${BLOG_POST_CARD_FIELDS}
    }
    categories(first: 100, where: { hideEmpty: true, language: $language, orderby: COUNT, order: DESC }) {
      nodes {
        id
        name
        slug
        uri
        count
        description
        language {
          code
        }
      }
    }
    tags(first: 100, where: { hideEmpty: true, language: $language, orderby: COUNT, order: DESC }) {
      nodes {
        id
        name
        slug
        uri
        count
        description
        language {
          code
        }
      }
    }
    comments(
      first: 20
      where: {
        contentType: [POST]
        parent: 0
        statusIn: [APPROVE]
        orderby: COMMENT_DATE
        order: DESC
      }
    ) {
      nodes {
        id
        content(format: RENDERED)
        date
        rating
        author {
          node {
            name
          }
        }
        commentedOn {
          node {
            ... on Post {
              title
              uri
              language {
                code
              }
            }
          }
        }
      }
    }
  }
`;

const BLOG_SUMMARY_QUERY = /* GraphQL */ `
  query StorefrontBlogSummary($language: LanguageCodeFilterEnum!, $first: Int = 20, $after: String) {
    posts(first: $first, after: $after, where: { language: $language }) {
      nodes {
        id
        databaseId
        slug
        uri
        title
        excerpt(format: RENDERED)
        date
        modified
        language {
          code
        }
        translations {
          id
          databaseId
          language {
            code
          }
        }
        author {
          node {
            id
            databaseId
            name
            slug
            uri
            description
            avatar(size: 96) {
              url
            }
          }
        }
        featuredImage {
          node {
            sourceUrl(size: LARGE)
            altText
            srcSet(size: LARGE)
            mediaDetails {
              width
              height
            }
          }
        }
        categories {
          nodes {
            id
            name
            slug
            uri
            language {
              code
            }
          }
        }
        tags {
          nodes {
            id
            name
            slug
            uri
            language {
              code
            }
          }
        }
        seo {
          readingTime
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

const BLOG_AUTHOR_DIRECTORY_QUERY = /* GraphQL */ `
  query StorefrontBlogAuthorDirectory($language: LanguageCodeFilterEnum!, $after: String) {
    posts(first: 100, after: $after, where: { language: $language }) {
      nodes {
        id
        author {
          node {
            id
            databaseId
            name
            slug
            uri
            description
            avatar(size: 192) {
              url
            }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

export async function getBlogData(languageCode: string, backendLanguageCode: string): Promise<CmsBlogData> {
  const usesBlogRestTerms = STOREFRONT_BACKEND_PROFILE === "blog";
  const query = usesBlogRestTerms
    ? createCoreBlogQuery(BLOG_SUMMARY_QUERY)
    : shouldPreferCoreGraphqlQueries(STOREFRONT_BACKEND_PROFILE)
      ? createCoreBlogQuery(BLOG_DATA_QUERY)
      : BLOG_DATA_QUERY;
  const [response, restTerms] = await Promise.all([
    requestGraphqlWithCompatibility<BlogDataResult>(
      graphqlRequest,
      query,
      { language: backendLanguageCode, first: ARCHIVE_BATCH_SIZE, after: null },
      BLOG_DATA_COMPATIBILITY_RULES,
    ),
    usesBlogRestTerms
      ? Promise.all([
          getRestListingTerms("categories", languageCode),
          getRestListingTerms("tags", languageCode),
        ])
      : Promise.resolve(null),
  ]);
  const { data, errors } = response;

  if (errors?.length) {
    throw new Error(errors.map(({ message }) => message).join("; "));
  }

  if (!data) {
    throw new Error("The blog data query returned no data");
  }

  let firstPage: BlogDataResult | null = data;
  const { nodes, hasMore } = await fetchArchiveNodesInBatches<RawBlogPost>(-1, async (first, after) => {
    let page = firstPage;
    firstPage = null;
    if (!page) {
      const result = await requestGraphqlWithCompatibility<BlogDataResult>(
        graphqlRequest, query, { language: backendLanguageCode, first, after }, BLOG_DATA_COMPATIBILITY_RULES,
      );
      if (result.errors?.length) throw new Error(result.errors.map(({ message }) => message).join("; "));
      if (!result.data) throw new Error("The blog pagination query returned no data");
      page = result.data;
    }
    return page.posts || { nodes: [], pageInfo: { hasNextPage: false } };
  });
  const localizedPosts = filterLocalizedBlogNodes(nodes, languageCode);
  const posts = localizedPosts.map(mapBlogPost);
  const authors = await mapAuthors(localizedPosts, languageCode);
  return {
    posts,
    categories: restTerms?.[0]
      || mapListingTerms(filterLocalizedBlogNodes(data.categories?.nodes || [], languageCode)),
    tags: restTerms?.[1]
      || mapListingTerms(filterLocalizedBlogNodes(data.tags?.nodes || [], languageCode)),
    authors,
    comments:
      data.comments?.nodes.flatMap((comment) => {
        const post = comment.commentedOn?.node;
        if (
          !post?.title
          || !post.uri
          || (
            post.language?.code
            && post.language.code.toLowerCase() !== languageCode.toLowerCase()
          )
        ) return [];
        return [{
          id: comment.id,
          author: comment.author?.node?.name?.trim() || "Anonymous",
          content: htmlToPlainText(comment.content || ""),
          date: comment.date || "",
          rating: comment.rating && comment.rating >= 1 && comment.rating <= 5 ? comment.rating : undefined,
          postTitle: post.title,
          postUri: post.uri,
        }];
      }).slice(0, 4) || [],
    hasMorePosts: hasMore,
  };
}

export async function getBlogSummaryData(
  languageCode: string,
  backendLanguageCode: string,
): Promise<CmsBlogData> {
  const query = shouldPreferCoreGraphqlQueries(STOREFRONT_BACKEND_PROFILE)
    ? createCoreBlogQuery(BLOG_SUMMARY_QUERY)
    : BLOG_SUMMARY_QUERY;
  const { data, errors } = await requestGraphqlWithCompatibility<BlogSummaryDataResult>(
    graphqlRequest,
    query,
    { language: backendLanguageCode },
    BLOG_DATA_COMPATIBILITY_RULES,
  );

  if (errors?.length) {
    throw new Error(errors.map(({ message }) => message).join("; "));
  }
  if (!data) {
    throw new Error("The blog summary query returned no data");
  }

  return {
    posts: filterLocalizedBlogNodes(data.posts?.nodes || [], languageCode).map(mapBlogPost),
    categories: [],
    tags: [],
    authors: [],
    comments: [],
    hasMorePosts: data.posts?.pageInfo.hasNextPage || false,
  };
}

export async function getBlogAuthorDirectory(backendLanguageCode: string, languageCode = backendLanguageCode): Promise<CmsBlogAuthor[]> {
  const posts: RawBlogPost[] = [];
  let after: string | null = null;

  do {
    const query = shouldPreferCoreGraphqlQueries(STOREFRONT_BACKEND_PROFILE)
      ? createCoreBlogQuery(BLOG_AUTHOR_DIRECTORY_QUERY)
      : BLOG_AUTHOR_DIRECTORY_QUERY;
    const response: GraphqlResponse<BlogAuthorDirectoryResult> = await requestGraphqlWithCompatibility<BlogAuthorDirectoryResult>(
      graphqlRequest,
      query,
      { language: backendLanguageCode, after },
      BLOG_DATA_COMPATIBILITY_RULES,
    );
    const pageData: BlogAuthorDirectoryResult | null = response.data;
    const errors = response.errors;
    if (errors?.length) throw new Error(errors.map(({ message }) => message).join("; "));
    if (!pageData?.posts) throw new Error("The blog author directory query returned no data");

    posts.push(...pageData.posts.nodes);
    if (!pageData.posts.pageInfo.hasNextPage) break;
    if (!pageData.posts.pageInfo.endCursor) {
      throw new Error("The blog author directory query returned an incomplete pagination cursor");
    }
    after = pageData.posts.pageInfo.endCursor;
  } while (after);

  return mapAuthors(filterLocalizedBlogNodes(posts, languageCode), languageCode);
}

function mapListingTerms(terms: RawBlogListingTerm[] | undefined): CmsBlogTerm[] {
  const mapped = new Map<string, CmsBlogTerm>();
  terms?.forEach((term) => {
    if (!term.name || !term.slug || !term.uri) return;
    mapped.set(term.name.trim().toLocaleLowerCase(), {
      id: term.id,
      name: term.name,
      slug: term.slug,
      uri: term.uri,
      count: term.count || 0,
      description: htmlToPlainText(term.description || ""),
    });
  });
  return [...mapped.values()];
}

async function mapAuthors(posts: RawBlogPost[] | undefined, languageCode: string): Promise<CmsBlogAuthor[]> {
  const authors = new Map<string, CmsBlogAuthor>();
  const authorIds = new Map<string, number>();
  posts?.forEach((post) => {
    const author = post.author?.node;
    if (!author) return;
    const existing = authors.get(author.id);
    if (existing) {
      existing.postCount += 1;
      return;
    }
    authors.set(author.id, {
      id: author.id,
      name: author.name?.trim() || "Unknown author",
      slug: author.slug || "",
      uri: author.uri,
      bio: author.description?.trim() || "",
      avatarUrl: author.avatar?.url || null,
      postCount: 1,
    });
    authorIds.set(author.id, author.databaseId);
  });
  const localizedBios = await getLocalizedAuthorBios([...authorIds.values()], languageCode);
  for (const author of authors.values()) {
    const id = authorIds.get(author.id);
    if (id !== undefined) author.bio = localizedBios.get(id) || author.bio;
  }
  return [...authors.values()].sort((left, right) => right.postCount - left.postCount);
}

async function getRestListingTerms(
  resource: "categories" | "tags",
  languageCode: string,
): Promise<CmsBlogTerm[]> {
  if (!BACKEND_ORIGIN) {
    throw new Error("The blog taxonomy endpoint is unavailable because no backend origin is configured");
  }
  const url = new URL(`wp-json/wp/v2/${resource}`, BACKEND_BASE_URL);
  url.searchParams.set("per_page", "100");
  url.searchParams.set("hide_empty", "true");
  url.searchParams.set("lang", languageCode);
  url.searchParams.set("_fields", "id,name,slug,link,count,description");
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`The blog ${resource} query failed with status ${response.status}`);
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error(`The blog ${resource} query returned an invalid payload`);
  }

  return payload.flatMap((term: RestBlogListingTerm) => {
    if (!Number.isInteger(term?.id) || !term.name || !term.slug || !term.link) return [];
    const description = typeof term.description === "string"
      ? term.description
      : term.description?.rendered || "";
    return [{
      id: String(term.id),
      name: htmlToPlainText(term.name),
      slug: term.slug,
      uri: backendPathFromUrl(term.link, ""),
      count: Number.isFinite(term.count) ? term.count : 0,
      description: htmlToPlainText(description),
    }];
  });
}
