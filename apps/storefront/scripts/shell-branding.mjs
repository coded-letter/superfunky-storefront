export function brandFallbackShell(html, siteName, tagline, escapeAttribute) {
  const name = typeof siteName === "string" && siteName.trim() ? siteName.trim() : "FunkyCommerce";
  const description = typeof tagline === "string" && tagline.trim() ? tagline.trim() : `Explore ${name}.`;
  return html
    .replace(/<title(?:\s[^>]*)?>[\s\S]*?<\/title>/i, () => `<title>${escapeAttribute(name)}</title>`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/i, (_, start, end) => `${start}${escapeAttribute(description)}${end}`)
    .replace(/(<meta\s+name="apple-mobile-web-app-title"\s+content=")[^"]*(")/i, (_, start, end) => `${start}${escapeAttribute(name)}${end}`);
}
