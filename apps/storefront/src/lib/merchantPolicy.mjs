export function parseMerchantPolicy(input) {
  if (input == null || input === "") return null;
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch (error) {
      console.error("[seo] Invalid merchant policy JSON", error);
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)
    || !Array.isArray(value.shipping) || (value.returns !== null && (typeof value.returns !== "object" || Array.isArray(value.returns)))) {
    console.error("[seo] Invalid merchant policy configuration");
    return null;
  }
  return value;
}

export function merchantOrganization(policy, name, origin) {
  if (!policy?.returns || !name || !origin) return undefined;
  return { "@context": "https://schema.org", "@type": "Organization", name, url: origin, hasMerchantReturnPolicy: policy.returns };
}
