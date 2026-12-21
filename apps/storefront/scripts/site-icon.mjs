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
export async function selfHostSiteIcon(iconUrl, outputDirectory, fetchImpl = fetch, basename = "site-icon") {
  if (!iconUrl || !/^https?:\/\//i.test(iconUrl)) return "";
  try {
    const response = await fetchImpl(iconUrl, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) {
      console.warn(`[site-icon] Icon download failed with status ${response.status}; retaining its original URL.`);
      return "";
    }
    const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const extension = ICON_EXTENSIONS[contentType]
      || ((!contentType || contentType === "application/octet-stream") ? ICON_EXTENSIONS[iconMimeType(iconUrl)] : "")
      || "";
    if (!extension) {
      console.warn("[site-icon] Icon download returned an unsupported content type; retaining its original URL.");
      return "";
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_ICON_BYTES) {
      console.warn("[site-icon] Icon download was empty or too large; retaining its original URL.");
      return "";
    }
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(resolve(outputDirectory, `${basename}.${extension}`), bytes);
    return `/${basename}.${extension}`;
  } catch (error) {
    console.warn("[site-icon] Unable to self-host the configured icon; retaining its original URL.", error);
    return "";
  }
}

export function renderSiteIconLinks(href, escapeAttribute = (value) => value, assets = {}) {
  const primary = assets.ico || href || assets.svg || "";
  const icons = [...new Set([primary, assets.svg].filter(Boolean))].map((icon) => {
    const type = iconMimeType(icon);
    return `<link rel="icon"${type ? ` type="${type}"` : ""} href="${escapeAttribute(icon)}" data-site-icon>`;
  });
  const apple = assets.apple || href || primary;
  if (apple) icons.push(`<link rel="apple-touch-icon" href="${escapeAttribute(apple)}" data-site-icon>`);
  return icons;
}

export function stripSiteIconLinks(html) {
  return html.replace(/\s*<link\b[^>]*\brel=(["'])(?:icon|shortcut icon|apple-touch-icon|apple-touch-icon-precomposed)\1[^>]*>/gi, "");
}

export function replaceSiteIconLinks(html, href, escapeAttribute, assets) {
  const links = renderSiteIconLinks(href, escapeAttribute, assets);
  if (!links.length) return html;
  return stripSiteIconLinks(html).replace("</head>", `    ${links.join("\n    ")}\n  </head>`);
}

export function siteIconRedirects(href, assets = {}) {
  const defaultIcon = href || assets.apple || assets.ico || assets.svg || "";
  const favicon = assets.ico || defaultIcon;
  const apple = assets.apple || defaultIcon;
  return [
    ["/favicon.ico", favicon],
    ...["/apple-touch-icon.png", "/apple-touch-icon-precomposed.png", "/icons/app/apple-touch-icon.png"].map((path) => [path, apple]),
    ["/icons/app/icon.svg", assets.svg || defaultIcon],
    ...["/icons/app/icon-192.png", "/icons/app/icon-512.png", "/icons/app/maskable-512.png"].map((path) => [path, defaultIcon]),
  ].filter(([, target]) => target && !/\s/.test(target))
    .map(([path, target]) => `${path}  ${target}  200!`);
}
