async function fetchPages(endpoint, fetchImpl) {
  const nodes = [];
  for (let page = 1; page <= 1000; page += 1) {
    const url = new URL(endpoint);
    url.searchParams.set("per_page", "100");
    url.searchParams.set("page", String(page));
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(20_000) });
    if (response.status === 404 && page === 1) return null;
    if (!response.ok) throw new Error(`WooCommerce Store API route discovery failed with status ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("WooCommerce Store API route discovery returned a non-array payload");
    nodes.push(...data);
    const header = response.headers.get("x-wp-totalpages");
    const total = Number(header);
    if (header !== null && Number.isSafeInteger(total) && total >= 0) {
      if (page >= total) return nodes;
      if (!data.length) throw new Error("WooCommerce Store API route discovery returned an incomplete page");
    } else if (data.length < 100) {
      return nodes;
    }
  }
  throw new Error("WooCommerce Store API route discovery exceeded 1,000 pagination batches");
}

function termNode(term, type, linkField) {
  const databaseId = Number(term?.id);
  const name = typeof term?.name === "string" ? term.name.trim() : "";
  const slug = typeof term?.slug === "string" ? term.slug.trim() : "";
  const link = term?.[linkField];
  if (!Number.isSafeInteger(databaseId) || databaseId <= 0 || !name || !slug || typeof link !== "string") return null;
  try {
    const url = new URL(link);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return { connectionName: "terms", node: { __typename: type, databaseId, name, slug, uri: url.pathname, storeApiDiscovered: true } };
  } catch {
    return null;
  }
}

export async function discoverStoreApiProductRouteNodes(backendBaseUrl, fetchImpl = fetch) {
  const products = await fetchPages(new URL("wp-json/wc/store/v1/products", backendBaseUrl), fetchImpl);
  if (products === null) return [];
  const nodes = products.flatMap((product) => {
    const databaseId = Number(product?.id);
    const name = typeof product?.name === "string" ? product.name.trim() : "";
    let url;
    try {
      url = new URL(product?.permalink);
    } catch {
      return [];
    }
    if (!Number.isSafeInteger(databaseId) || databaseId <= 0 || !name || !["http:", "https:"].includes(url.protocol)) return [];
    const productType = { variable: "VariableProduct", external: "ExternalProduct", grouped: "GroupProduct" }[product.type] || "SimpleProduct";
    const productNode = {
      connectionName: "contentNodes",
      node: {
        __typename: productType,
        databaseId,
        title: name,
        name,
        slug: typeof product.slug === "string" ? product.slug : "",
        uri: url.pathname,
        date: product.date_created || null,
        modified: product.date_modified || null,
        image: product.images?.[0]?.src ? {
          sourceUrl: product.images[0].src,
          altText: product.images[0].alt || "",
          mimeType: null,
          mediaDetails: null,
        } : null,
      },
    };
    const terms = [
      ["categories", "ProductCategory"],
      ["tags", "ProductTag"],
      ["brands", "ProductBrand"],
    ].flatMap(([key, type]) =>
      Array.isArray(product[key]) ? product[key].map((term) => termNode(term, type, "link")).filter(Boolean) : []);
    return [productNode, ...terms];
  });
  return [...new Map(nodes.map((entry) => [`${entry.node.__typename}:${entry.node.databaseId}`, entry])).values()];
}

export async function discoverStoreApiBrandRouteNodes(backendBaseUrl, fetchImpl = fetch) {
  const brands = await fetchPages(new URL("wp-json/wc/store/v1/products/brands", backendBaseUrl), fetchImpl);
  if (brands === null) return null;
  return brands.map((brand) => termNode(brand, "ProductBrand", "permalink")).filter(Boolean);
}
