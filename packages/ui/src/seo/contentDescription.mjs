import { decodeHTMLStrict } from "entities";

export function contentDescription(html) {
  if (typeof html !== "string" || !html.trim()) return "";
  const content = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  for (const match of content.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p\s*>/gi)) {
    const markup = `<p ${match[1]}>${match[2]}`;
    if (/<[^>]*\shidden(?:\s|=|\/?>)|aria-hidden\s*=\s*["']?true\b|display\s*:\s*none|visibility\s*:\s*hidden|\[[a-z][^\]]*\]/i.test(markup)) continue;
    const text = decodeHTMLStrict(match[2].replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
    if (text) return Array.from(text).slice(0, 180).join("").trim();
  }
  return "";
}
