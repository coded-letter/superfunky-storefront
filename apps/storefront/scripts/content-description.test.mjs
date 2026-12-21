import assert from "node:assert/strict";
import test from "node:test";
import { contentDescription } from "../../../packages/ui/src/seo/contentDescription.mjs";
import { cmsRouteFromNode } from "./route-paths.mjs";

test("page fallback describes a visible paragraph without scripts or shortcode content", () => {
  const html = '<script>privateCode()</script><p hidden>Hidden text</p><p>[slider id="1"]</p><p>Fresh &amp; <strong>local</strong> products.</p>';
  assert.equal(contentDescription(html), "Fresh & local products.");
  assert.equal(contentDescription("<p>[hero]</p><style>body{}</style>"), "");
  assert.equal(contentDescription("<p>Discover hidden treasures.</p>"), "Discover hidden treasures.");
  assert.equal(contentDescription(`<p>${"😀".repeat(181)}</p>`), "😀".repeat(180));
  const page = { __typename: "Page", uri: "/about/", title: "About", headlessContent: html };
  assert.equal(cmsRouteFromNode(page, "contentNodes").description, "Fresh & local products.");
  assert.equal(cmsRouteFromNode({ ...page, seo: { metaDesc: "Custom description" } }, "contentNodes").description, "Custom description");
  assert.equal(cmsRouteFromNode({ ...page, seo: { opengraphDescription: "Social description" } }, "contentNodes").description, "Social description");
});
