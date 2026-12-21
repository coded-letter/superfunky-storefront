import { positive, withPostRating } from "./productJsonLd.mjs";

export function contentUrlOnSite(path, canonical) {
  if (!path || !canonical) return undefined;
  try {
    const site = new URL(canonical);
    const url = new URL(path, site);
    if (!["http:", "https:"].includes(url.protocol)) return undefined;
    return new URL(`${url.pathname}${url.search}${url.hash}`, site.origin).href;
  } catch {
    return undefined;
  }
}

export function buildPostStructuredData({ base, post, siteName, absoluteUrl }) {
  const categories = (post.categories || []).map((term) => term?.name).filter(Boolean);
  const tags = (post.tags || []).map((term) => term?.name).filter(Boolean);
  const authorUrl = post.author?.uri && absoluteUrl ? absoluteUrl(post.author.uri) : undefined;
  const firstCategory = post.categories?.[0];
  const categoryUrl = firstCategory?.uri && absoluteUrl ? absoluteUrl(firstCategory.uri) : undefined;
  const categoryName = typeof firstCategory?.name === "string" ? firstCategory.name.trim() : "";
  const series = categoryName && categoryUrl
    ? { "@type": "CreativeWorkSeries", "@id": `${categoryUrl.replace(/#.*$/, "")}#series`, name: categoryName, url: categoryUrl }
    : undefined;
  const existingPartOf = base.isPartOf
    ? Array.isArray(base.isPartOf) ? base.isPartOf : [base.isPartOf]
    : [];
  return withPostRating({
    ...base,
    "@type": base["@type"] === "WebPage" ? "BlogPosting" : base["@type"],
    ...(post.title?.trim() ? { headline: post.title.trim() } : {}),
    mainEntityOfPage: base.url ? { "@type": "WebPage", "@id": base.url } : undefined,
    author: post.author?.name && post.author.id !== "unknown"
      ? { "@type": "Person", name: post.author.name, url: authorUrl || undefined }
      : base.author,
    publisher: base.publisher || (siteName ? { "@type": "Organization", name: siteName } : undefined),
    wordCount: positive(post.wordCount) || undefined,
    articleSection: categories.length ? categories : undefined,
    isPartOf: series ? [...existingPartOf, series] : base.isPartOf,
    keywords: base.keywords || (tags.length ? tags.join(", ") : undefined),
    commentCount: positive(post.comments?.length) || undefined,
  }, post);
}

export function buildAuthorStructuredData({ base, author }) {
  return {
    ...base,
    "@type": "ProfilePage",
    author: undefined,
    datePublished: undefined,
    dateModified: undefined,
    headline: undefined,
    mainEntity: {
      "@type": "Person",
      name: author?.name || base.name,
      url: base.url,
      description: author?.bio || undefined,
      image: author?.avatarUrl || undefined,
    },
  };
}
