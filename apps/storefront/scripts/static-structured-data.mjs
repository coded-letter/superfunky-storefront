const AVAILABILITY = {
  instock: "https://schema.org/InStock",
  outofstock: "https://schema.org/OutOfStock",
  onbackorder: "https://schema.org/BackOrder",
};

function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function availabilityFor({ stockStatus, inStock, backordersAllowed }) {
  const status = String(stockStatus || "").toLowerCase().replace(/[^a-z]/g, "");
  if (AVAILABILITY[status]) return AVAILABILITY[status];
  if (inStock === true) return AVAILABILITY.instock;
  if (inStock === false) return backordersAllowed ? AVAILABILITY.onbackorder : AVAILABILITY.outofstock;
  return undefined;
}

function ratingFor(summary) {
  const count = positive(summary?.count);
  const average = Number(summary?.average);
  if (!count || !Number.isFinite(average) || average < 1 || average > 5) return undefined;
  return {
    "@type": "AggregateRating",
    ratingValue: Number(average.toFixed(2)),
    ratingCount: count,
    bestRating: 5,
    worstRating: 1,
  };
}

// Offers use the price and stock captured at build time (the last known values).
// Live price and stock are still hydrated in the browser; each rebuild refreshes this snapshot.
function buildOffers(card, variations, { currency, url }) {
  const amounts = (variations || []).map((variation) => positive(variation?.priceAmount)).filter(Boolean);
  const price = positive(card?.priceAmount);
  if (!price && !amounts.length) return undefined;
  const availability = availabilityFor(card || {});
  if (amounts.length > 1 && Math.min(...amounts) !== Math.max(...amounts)) {
    return {
      "@type": "AggregateOffer",
      priceCurrency: currency,
      lowPrice: Math.min(...amounts),
      highPrice: Math.max(...amounts),
      offerCount: amounts.length,
      availability,
      url,
    };
  }
  return {
    "@type": "Offer",
    price: price || amounts[0],
    priceCurrency: currency,
    availability,
    url,
    itemCondition: "https://schema.org/NewCondition",
  };
}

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
    const rating = ratingFor(value.engagementRating);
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
      aggregateRating: rating,
    };
  }
  if (value.card && value.gallery) {
    const card = value.card;
    const url = base.url;
    const rating = ratingFor(card.engagementRating);
    const brand = value.brands?.[0]?.name;
    return {
      ...base,
      "@type": "Product",
      name: value.name || base.name,
      sku: value.sku || undefined,
      image: value.gallery.length ? value.gallery.map((item) => item.sourceUrl).filter(Boolean) : base.image,
      brand: brand ? { "@type": "Brand", name: brand } : undefined,
      category: value.categories?.[0]?.name || undefined,
      offers: buildOffers(card, card.variations, { currency, url }),
      aggregateRating: rating,
    };
  }
  return base;
}
