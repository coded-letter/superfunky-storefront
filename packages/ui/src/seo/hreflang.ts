export function absoluteHreflangUrl(value: string | undefined, origin?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = origin ? new URL(value, origin) : new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}
