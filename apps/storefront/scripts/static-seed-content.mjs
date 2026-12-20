const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

function link(href, label) {
  return href ? `<a href="${esc(href)}">${esc(label)}</a>` : esc(label);
}

function image(url, alt = "") {
  return url ? `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async">` : "";
}

function renderPostList(posts) {
  const items = (posts || []).filter((post) => post?.title).map((post) => {
    const href = post.href || (post.slug ? `/blog/${post.slug}/` : "");
    return `<li>${image(post.imageUrl, post.title)}<h3>${link(href, post.title)}</h3>${
      post.excerpt ? `<p>${esc(post.excerpt)}</p>` : ""
    }</li>`;
  });
  return items.length ? `<ul class="storefront-static-list" data-static-post-list>${items.join("")}</ul>` : "";
}

function savedPrice(product) {
  return product?.priceRangeLabel || product?.priceLabel || "";
}

function renderProductList(products) {
  const items = (products || []).filter((product) => product?.name).map((product) => (
    `<li>${image(product.imageUrl, product.name)}<h3>${link(product.href, product.name)}</h3>${
      savedPrice(product) ? `<p>${esc(savedPrice(product))}</p>` : ""
    }</li>`
  ));
  return items.length ? `<ul class="storefront-static-list" data-static-product-list>${items.join("")}</ul>` : "";
}

function renderTermLinks(label, terms) {
  const items = (terms || []).filter((term) => term?.name).map((term) => link(term.uri, term.name));
  return items.length ? `<p><strong>${esc(label)}:</strong> ${items.join(", ")}</p>` : "";
}

function renderAttributes(attributes) {
  const rows = (attributes || [])
    .filter((attribute) => attribute?.visible !== false && attribute?.options?.length)
    .map((attribute) => `<tr><th>${esc(attribute.label || attribute.name)}</th><td>${esc(attribute.options.join(", "))}</td></tr>`);
  return rows.length ? `<table data-static-product-attributes><tbody>${rows.join("")}</tbody></table>` : "";
}

export function renderStaticSeedContent(routeType, value) {
  if (!value || typeof value !== "object") return "";
  if (value.posts && value.taxonomy && !value.products) {
    return `${value.descriptionHtml ? `<div class="entry-content">${value.descriptionHtml}</div>` : ""}${renderPostList(value.posts)}`;
  }
  if (value.products && value.taxonomy) {
    return `${value.descriptionHtml ? `<div class="entry-content">${value.descriptionHtml}</div>` : ""}${renderProductList(value.products)}`;
  }
  if (routeType === "User" || (value.posts && value.bio !== undefined)) {
    return `${value.bio ? `<p>${esc(value.bio)}</p>` : ""}${renderPostList(value.posts)}`;
  }
  if (value.descriptionHtml !== undefined && value.gallery) {
    const gallery = value.gallery.map((item) => image(item.sourceUrl, item.altText || value.name)).join("");
    const price = savedPrice(value.card);
    return `${price ? `<p>${esc(price)}</p>` : ""}${gallery ? `<div data-static-product-gallery>${gallery}</div>` : ""}${
      value.shortDescriptionHtml ? `<div class="entry-content">${value.shortDescriptionHtml}</div>` : ""
    }${value.descriptionHtml ? `<div class="entry-content">${value.descriptionHtml}</div>` : ""}${
      renderAttributes(value.attributes)
    }${renderTermLinks("Categories", value.categories)}${renderTermLinks("Brands", value.brands)}${
      renderTermLinks("Tags", value.tags)
    }`;
  }
  return "";
}
