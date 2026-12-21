import assert from "node:assert/strict";
import test from "node:test";
import { merchantOrganization, parseMerchantPolicy } from "./merchantPolicy.mjs";
import { omitUnsupportedNavigationLeafFields } from "./navigation.ts";

test("merchant policy JSON is normalized and added only to a named organization", () => {
  const policy = { returns: { "@type": "MerchantReturnPolicy", applicableCountry: ["PL"] }, shipping: [] };
  assert.deepEqual(parseMerchantPolicy(JSON.stringify(policy)), policy);
  assert.deepEqual(merchantOrganization(policy, "Shop", "https://shop.example"), {
    "@context": "https://schema.org", "@type": "Organization", name: "Shop",
    url: "https://shop.example", hasMerchantReturnPolicy: policy.returns,
  });
  assert.equal(merchantOrganization({ returns: null, shipping: [] }, "Shop", "https://shop.example"), undefined);
  assert.equal(merchantOrganization(policy, "", "https://shop.example"), undefined);
  assert.equal(parseMerchantPolicy(null), null);
});

test("older themes remove only the unavailable merchant policy navigation field", () => {
  const query = "{\n  baseCurrency\n  merchantPolicy\n  branding { storeName }\n}";
  const fallback = omitUnsupportedNavigationLeafFields(query, [{ message: 'Cannot query field "merchantPolicy" on type "FunkyCommerceStorefrontConfig".' }]);
  assert.equal(fallback, "{\n  baseCurrency\n  branding { storeName }\n}");
});
