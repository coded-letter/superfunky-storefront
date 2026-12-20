import { normalizePublicRoutePath, validateStorefrontHydrationPayload } from "@funky/shared";
import { artifactCommerceHint, type ArtifactCommerceHint } from "./artifactCommerceHint.ts";

type PreviewImage = { url: string; alt: string };
type PreviewItem = { id: number; title: string; href: string; image: PreviewImage | null };

export type ArtifactCommercePreview = {
  kind: "product" | "taxonomy";
  title: string;
  description: string;
  image: PreviewImage | null;
  items: PreviewItem[];
};

function imageFrom(value: unknown): PreviewImage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const image = value as Record<string, unknown>;
  if (typeof image.url !== "string") return null;
  try {
    const url = new URL(image.url);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    return { url: url.href, alt: typeof image.alt === "string" ? image.alt : "" };
  } catch {
    return null;
  }
}

function itemFrom(value: unknown, origin: string): PreviewItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (item.type !== "product" || !Number.isSafeInteger(item.databaseId) || Number(item.databaseId) <= 0
    || typeof item.title !== "string" || !item.title.trim() || typeof item.uri !== "string") return null;
  try {
    const url = new URL(item.uri, origin);
    if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) return null;
    return {
      id: Number(item.databaseId),
      title: item.title,
      href: `${url.pathname}${url.search}${url.hash}`,
      image: imageFrom(item.featuredImage),
    };
  } catch {
    return null;
  }
}

export function artifactCommercePreview(
  payload: unknown,
  pathname: string,
  shell: string,
  language: string,
  visibleKind: "product" | "archive",
  expected: ArtifactCommerceHint,
  origin: string,
): ArtifactCommercePreview | null {
  const hint = artifactCommerceHint(payload, pathname, shell, language, visibleKind);
  if (!hint || hint.kind !== expected.kind
    || (hint.kind === "taxonomy" && expected.kind === "taxonomy" && hint.taxonomy !== expected.taxonomy)) return null;
  const parsed = validateStorefrontHydrationPayload(payload);
  const route = normalizePublicRoutePath(pathname);
  if (!parsed.ok || !route) return null;
  const entries = parsed.value.entries.filter(({ cacheKey }) => cacheKey === `artifact-route:v1:${route}`);
  if (entries.length !== 1) return null;
  const value = entries[0].value;
  if (!value || typeof value !== "object" || Array.isArray(value)
    || typeof value.title !== "string" || !value.title.trim()) return null;
  if (hint.kind === "product") {
    return {
      kind: "product",
      title: value.title,
      description: typeof value.excerpt === "string" ? value.excerpt : "",
      image: imageFrom(value.featuredImage),
      items: [],
    };
  }
  if (!Array.isArray(value.items)) return null;
  return {
    kind: "taxonomy",
    title: value.title,
    description: typeof value.description === "string" ? value.description : "",
    image: null,
    items: value.items.flatMap((item) => {
      const preview = itemFrom(item, origin);
      return preview ? [preview] : [];
    }),
  };
}

export function readInitialArtifactCommercePreview(
  pathname: string,
  language: string,
  expected: ArtifactCommerceHint,
): ArtifactCommercePreview | null {
  if (typeof document === "undefined" || pathname !== window.location.pathname || window.location.search) return null;
  const visibleKind = expected.kind === "product" ? "product" : "archive";
  if (!document.querySelector(`#root main.storefront-artifact--${visibleKind}`)) return null;
  const shell = document.querySelector<HTMLMetaElement>('meta[name="storefront-artifact-shell"]')?.content;
  const serialized = document.getElementById("storefront-route-payload")?.textContent;
  if (!shell || !serialized) return null;
  try {
    return artifactCommercePreview(JSON.parse(serialized), pathname, shell, language, visibleKind, expected, window.location.origin);
  } catch (error) {
    console.warn("Artifact commerce preview could not be parsed; using live data.", error);
    return null;
  }
}
