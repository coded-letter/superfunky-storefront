export const INLINE_HYDRATION_SEED_LIMIT_BYTES = 120_000;

// Small hydration payloads ride along in the HTML so first paint does not wait on extra requests;
// anything past the byte budget stays an external asset.
export function splitInlineHydrationSeeds(urls, payloads, limit = INLINE_HYDRATION_SEED_LIMIT_BYTES) {
  const inlineSeeds = [];
  const remainingUrls = [];
  let used = 0;
  for (const url of urls) {
    const serialized = payloads.get(url);
    if (serialized && used + serialized.length <= limit) {
      try {
        inlineSeeds.push(JSON.parse(serialized));
        used += serialized.length;
        continue;
      } catch {
        // fall through to external asset
      }
    }
    remainingUrls.push(url);
  }
  return { inlineSeeds, remainingUrls };
}
