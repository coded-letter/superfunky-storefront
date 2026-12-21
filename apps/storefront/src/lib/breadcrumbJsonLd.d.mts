export function buildBreadcrumbJsonLd(
  items: ReadonlyArray<{ label: string; href?: string }>,
  origin?: string,
): Record<string, unknown>;
export function serializeJsonLd(value: unknown): string;
