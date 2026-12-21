const AVAILABILITY = {
  instock: "https://schema.org/InStock",
  outofstock: "https://schema.org/OutOfStock",
  onbackorder: "https://schema.org/BackOrder",
};

export function positive(value) {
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

export function ratingFor(summary, reviewCount) {
  const count = positive(summary?.count);
  const average = Number(summary?.average);
  if (!count || !Number.isFinite(average) || average < 1 || average > 5) return undefined;
  return {
    "@type": "AggregateRating",
    ratingValue: Number(average.toFixed(2)),
    ratingCount: count,
    reviewCount: positive(reviewCount) || undefined,
    bestRating: 5,
    worstRating: 1,
  };
}

function plainText(html) {
  return String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

// Published, top-level comments that carry a 1-5 star rating (WooCommerce reviews).
export function ratedReviews(reviews) {
  return (Array.isArray(reviews) ? reviews : []).filter((review) => {
    const rating = Number(review?.rating);
    const topLevel = (!review?.parentId || review.parentId === "0") && !review?.parentDatabaseId;
    const pending = review?.isPending === true || String(review?.id || "").startsWith("pending-");
    return topLevel && !pending && Number.isFinite(rating) && rating >= 1 && rating <= 5;
  });
}

// Guest star ratings win when present; otherwise the rated reviews form the aggregate.
export function aggregateRatingFor(engagementRating, reviews) {
  const rated = ratedReviews(reviews);
  const fromEngagement = ratingFor(engagementRating, rated.length);
  if (fromEngagement) return fromEngagement;
  if (!rated.length) return undefined;
  const average = rated.reduce((total, review) => total + Number(review.rating), 0) / rated.length;
  return ratingFor({ count: rated.length, average }, rated.length);
}

export function reviewNodes(reviews, limit = 10) {
  return ratedReviews(reviews)
    .map((review) => {
      const author = plainText(review.author);
      if (!author) return null;
      const body = plainText(review.content);
      return {
        "@type": "Review",
        author: { "@type": "Person", name: author },
        datePublished: review.date || undefined,
        reviewBody: body || undefined,
        reviewRating: {
          "@type": "Rating",
          ratingValue: Number(review.rating),
          bestRating: 5,
          worstRating: 1,
        },
      };
    })
    .filter(Boolean)
    .slice(0, limit);
}

// Offers use the price and stock captured at build time (the last known values).
// Live price and stock are still hydrated in the browser; each rebuild refreshes this snapshot.
export function buildOffers(card, variations, { currency, url }) {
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
  };
}

export function buildProductStructuredData({ base, product, currency, merchantPolicy }) {
  const card = product?.card;
  if (!card) return base;
  const brand = product.brands?.[0]?.name;
  const images = [...new Set([card.imageUrl, ...(product.gallery || []).map((item) => item.sourceUrl)].filter(Boolean))];
  const offers = buildOffers(card, card.variations, { currency, url: base.url });
  if (offers?.["@type"] === "Offer" && card.commerceProductType === "simple" && product.requiresShipping === true && merchantPolicy?.shipping?.length) {
    const matchingRates = merchantPolicy.shipping.filter((detail) => detail?.shippingRate?.currency === offers.priceCurrency);
    if (matchingRates.length) offers.shippingDetails = matchingRates;
  }
  return {
    ...base,
    "@type": "Product",
    name: product.name || base.name,
    sku: product.sku?.trim() || undefined,
    productID: product.sku?.trim() || base.url || undefined,
    image: images.length ? images : base.image,
    brand: brand ? { "@type": "Brand", name: brand } : undefined,
    category: product.categories?.[0]?.name || undefined,
    offers,
    aggregateRating: aggregateRatingFor(card.engagementRating, product.reviews),
    review: reviewNodes(product.reviews).length ? reviewNodes(product.reviews) : undefined,
  };
}

export function withPostRating(node) {
  return { ...node, aggregateRating: undefined };
}
