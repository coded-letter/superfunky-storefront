import { createHash } from "node:crypto";

export function mediaDocumentProxyRule(backendBaseUrl) {
  const target = new URL("wp-content/uploads/:splat", backendBaseUrl);
  return `/wp-content/uploads/*  ${target.href}  200`;
}

export function registerPublicMediaProxyRoute(storefrontUrl, backendBaseUrl, routes) {
  const mediaUrl = new URL(storefrontUrl, backendBaseUrl);
  const integrity = createHash("sha256").update(mediaUrl.pathname).digest("hex");
  const filename = mediaUrl.pathname.split("/").pop() || "media";
  const publicPath = `/media/${integrity}/${filename}`;
  const target = new URL(`.${mediaUrl.pathname}`, backendBaseUrl).href;
  const existingTarget = routes.get(publicPath);
  if (existingTarget && existingTarget !== target) {
    throw new Error(`Public media integrity collision for ${publicPath}`);
  }
  routes.set(publicPath, target);
  return `${publicPath}${mediaUrl.search}${mediaUrl.hash}`;
}

export function rewriteStaticProxiedMediaUrls(html, {
  backendBaseUrl,
  routes,
  normalizeUrl,
  decodeAttribute,
  escapeAttribute,
}) {
  const backend = new URL(backendBaseUrl);
  return html.replace(/\s(href|src)=(["'])(.*?)\2/gi, (attribute, name, quote, encodedUrl) => {
    const storefrontUrl = normalizeUrl(decodeAttribute(encodedUrl), {
      backendOrigin: backend.origin,
      backendBasePath: backend.pathname.replace(/\/+$/, ""),
      baseUrl: backend.origin,
      includeAllUploads: name.toLowerCase() === "href",
    });
    if (!storefrontUrl) return attribute;
    const opaqueUrl = registerPublicMediaProxyRoute(storefrontUrl, backendBaseUrl, routes);
    return ` ${name}=${quote}${escapeAttribute(opaqueUrl)}${quote}`;
  });
}
