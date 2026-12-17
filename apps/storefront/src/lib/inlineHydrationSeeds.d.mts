export const INLINE_HYDRATION_SEED_LIMIT_BYTES: number;
export function splitInlineHydrationSeeds(
  urls: string[],
  payloads: Map<string, string>,
  limit?: number,
): { inlineSeeds: unknown[]; remainingUrls: string[] };
