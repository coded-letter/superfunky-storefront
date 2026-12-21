import type { CmsAuthorArchive } from "./authors";
import type { CmsPost } from "./posts";

export function contentUrlOnSite(path: string, canonical: unknown): string | undefined;
export function buildPostStructuredData(args: {
  base: Record<string, unknown>;
  post: CmsPost;
  siteName?: string;
  absoluteUrl?: (path: string) => string | undefined;
}): Record<string, unknown>;
export function buildAuthorStructuredData(args: {
  base: Record<string, unknown>;
  author: CmsAuthorArchive;
}): Record<string, unknown>;
