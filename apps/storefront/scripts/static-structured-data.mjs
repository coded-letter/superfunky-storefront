import { buildProductStructuredData, positive } from "../src/lib/productJsonLd.mjs";

export function buildStaticStructuredData({ route, base, value, currency, siteName, absoluteUrl }) {
  if (route.type === "User") {
    const name = value?.name || base.name;
    return {
      ...base,
      "@type": "ProfilePage",
      author: undefined,
      datePublished: undefined,
      dateModified: undefined,
      headline: undefined,
      mainEntity: {
        "@type": "Person",
        name,
        url: base.url,
        description: value?.bio || undefined,
        image: value?.avatarUrl || undefined,
      },
    };
  }
  if (!value || typeof value !== "object") return base;
  if (route.type === "Post" && value.title) {
    const categories = (value.categories || []).map((term) => term?.name).filter(Boolean);
    const tags = (value.tags || []).map((term) => term?.name).filter(Boolean);
    return {
      ...base,
      "@type": base["@type"] === "WebPage" ? "BlogPosting" : base["@type"],
      mainEntityOfPage: base.url ? { "@type": "WebPage", "@id": base.url } : undefined,
      author: value.author?.name
        ? {
            "@type": "Person",
            name: value.author.name,
            url: value.author.uri ? absoluteUrl(value.author.uri) : undefined,
          }
        : base.author,
      publisher: siteName ? { "@type": "Organization", name: siteName } : undefined,
      wordCount: positive(value.wordCount) || undefined,
      articleSection: categories.length ? categories : undefined,
      keywords: tags.length ? tags.join(", ") : undefined,
      commentCount: positive(value.comments?.length) || undefined,
      // Article and BlogPosting nodes do not accept aggregateRating (Rich Results reports an invalid object type).
      aggregateRating: undefined,
    };
  }
  if (value.card && value.gallery) {
    return buildProductStructuredData({ base, product: value, currency });
  }
  return base;
}
