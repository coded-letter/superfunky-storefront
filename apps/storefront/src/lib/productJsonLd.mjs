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

export function ratingFor(summary) {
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
    itemCondition: "https://schema.org/NewCondition",
  };
}

export function buildProductStructuredData({ base, product, currency }) {
  const card = product?.card;
  if (!card) return base;
  const brand = product.brands?.[0]?.name;
  const images = (product.gallery || []).map((item) => item.sourceUrl).filter(Boolean);
  return {
    ...base,
    "@type": "Product",
    name: product.name || base.name,
    sku: product.sku || undefined,
    image: images.length ? images : base.image,
    brand: brand ? { "@type": "Brand", name: brand } : undefined,
    category: product.categories?.[0]?.name || undefined,
    offers: buildOffers(card, card.variations, { currency, url: base.url }),
    aggregateRating: ratingFor(card.engagementRating),
  };
}
