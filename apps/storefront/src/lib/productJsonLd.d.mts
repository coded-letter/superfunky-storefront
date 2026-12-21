export function positive(value: unknown): number | null;
export function buildOffers(
  card: unknown,
  variations: unknown,
  options: { currency?: string; url?: string },
): Record<string, unknown> | undefined;
export function ratingFor(summary: unknown, reviewCount?: number): Record<string, unknown> | undefined;
export function buildProductStructuredData(args: {
  base: Record<string, unknown>;
  product: unknown;
  currency?: string;
  merchantPolicy?: import("./merchantPolicy.mjs").MerchantPolicy | null;
}): Record<string, unknown>;
export function withPostRating(
  node: Record<string, unknown>,
  post: unknown,
): Record<string, unknown>;
export function aggregateRatingFor(engagementRating: unknown, reviews: unknown): Record<string, unknown> | undefined;
export function ratedReviews(reviews: unknown): Array<Record<string, any>>;
export function reviewNodes(reviews: unknown, limit?: number): Array<Record<string, unknown>>;
