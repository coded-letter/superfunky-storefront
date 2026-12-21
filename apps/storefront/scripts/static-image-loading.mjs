export function staticImageLoadingOptions(index, priority, nativeLazy) {
  return { priority, eager: nativeLazy && index < 4, nativeLazy };
}

export function staticImageLoadingAttributes(attributes, { priority, eager, nativeLazy = false }) {
  const cleaned = attributes.replace(/\s(?:loading|fetchpriority)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  if (priority) {
    return cleaned.replace(/\sdecoding\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "") + ' loading="eager" fetchpriority="high" decoding="sync"';
  }
  if (eager) return cleaned + ' loading="eager"';
  if (nativeLazy) return cleaned + ' loading="lazy"';
  return cleaned
    .replace(/\ssrcset=(["'])(.*?)\1/gi, ' data-prerender-srcset=$1$2$1')
    .replace(/\ssrc=(["'])(.*?)\1/gi, ' data-prerender-src=$1$2$1')
    + ' loading="lazy"';
}
