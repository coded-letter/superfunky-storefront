import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const ICON_EXTENSIONS = {
  "image/png": "png",
  "image/svg+xml": "svg",
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
  "image/gif": "gif",
};
const MAX_ICON_BYTES = 2_000_000;

export function iconMimeType(path) {
  const extension = String(path).split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  return {
    png: "image/png",
    svg: "image/svg+xml",
    webp: "image/webp",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    ico: "image/x-icon",
    gif: "image/gif",
  }[extension] || "";
}

// Backend hosts are often blocked by robots.txt (noindex enforcement), which stops Google from
// reading a favicon hosted there. Self-hosting it keeps the icon crawlable from the storefront origin.
export async function selfHostSiteIcon(iconUrl, outputDirectory, fetchImpl = fetch) {
  if (!iconUrl || !/^https?:\/\//i.test(iconUrl)) return "";
  try {
    const response = await fetchImpl(iconUrl, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return "";
    const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const extension = ICON_EXTENSIONS[contentType]
      || ICON_EXTENSIONS[iconMimeType(iconUrl)]
      || "";
    if (!extension) return "";
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_ICON_BYTES) return "";
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(resolve(outputDirectory, `site-icon.${extension}`), bytes);
    return `/site-icon.${extension}`;
  } catch {
    return "";
  }
}

export function renderSiteIconLinks(href, escapeAttribute = (value) => value) {
  const type = iconMimeType(href);
  const typeAttribute = type ? ` type="${type}"` : "";
  return [
    `<link rel="icon"${typeAttribute} href="${escapeAttribute(href)}" data-site-icon>`,
    `<link rel="apple-touch-icon" href="${escapeAttribute(href)}" data-site-icon>`,
  ];
}

export function replaceSiteIconLinks(html, href, escapeAttribute) {
  if (!href) return html;
  const stripped = html.replace(/\s*<link\b[^>]*\brel=(["'])(?:icon|shortcut icon|apple-touch-icon)\1[^>]*>/gi, "");
  return stripped.replace("</head>", `    ${renderSiteIconLinks(href, escapeAttribute).join("\n    ")}\n  </head>`);
}
