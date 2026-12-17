export function positive(value: unknown): number | null;
export function buildOffers(
  card: unknown,
  variations: unknown,
  options: { currency?: string; url?: string },
): Record<string, unknown> | undefined;
export function ratingFor(summary: unknown): Record<string, unknown> | undefined;
export function buildProductStructuredData(args: {
  base: Record<string, unknown>;
  product: unknown;
  currency?: string;
}): Record<string, unknown>;
