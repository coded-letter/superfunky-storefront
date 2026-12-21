export function buildBreadcrumbJsonLd(items, origin) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => {
      let url;
      if (item.href && origin) {
        try {
          const parsed = new URL(item.href, origin);
          if (parsed.origin === origin && ["http:", "https:"].includes(parsed.protocol)) url = parsed.href;
        } catch {
          // Invalid links remain visible but are omitted from structured data.
        }
      }
      return {
        "@type": "ListItem",
        position: index + 1,
        name: item.label,
        ...(url ? { item: url } : {}),
      };
    }),
  };
}

export function serializeJsonLd(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
