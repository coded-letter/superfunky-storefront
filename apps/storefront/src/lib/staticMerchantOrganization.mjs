export function readStaticMerchantOrganization(head) {
  for (const script of head.querySelectorAll('script[data-storefront-seo][type="application/ld+json"]')) {
    let data;
    try {
      data = JSON.parse(script.textContent || "");
    } catch (error) {
      console.warn("[seo] Invalid static structured data", error);
      continue;
    }
    const nodes = Array.isArray(data) ? data : [data];
    const organization = nodes.find((node) =>
      node && typeof node === "object" && node["@type"] === "Organization" && node.hasMerchantReturnPolicy);
    if (organization) return organization;
  }
  return undefined;
}
