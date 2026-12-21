export function injectBuildScripts(html, config) {
  const gtmId = /^GTM-[A-Z0-9]+$/.test(config.gtmContainerId || "")
    ? config.gtmContainerId
    : "";
  const gtmHead = gtmId
    ? `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtmId}');</script>`
    : "";
  const gtmBody = gtmId
    ? `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${gtmId}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`
    : "";
  const headContent = [gtmHead, config.headScripts].filter(Boolean).join("\n");
  const bodyContent = [gtmBody, config.bodyScripts].filter(Boolean).join("\n");
  const footerContent = config.footerScripts;
  return html
    .replace("</head>", () => `${headContent ? `    ${headContent}\n` : ""}  </head>`)
    .replace(/<body(?:\s[^>]*)?>/i, (body) => `${body}${bodyContent ? `\n    ${bodyContent}` : ""}`)
    .replace("</body>", () => `${footerContent ? `    ${footerContent}\n` : ""}  </body>`);
}

export function injectFallbackStyles(html, asset, escapeAttribute, { hasRuntime = true } = {}) {
  if (!asset) return html;
  const critical = `<link rel="stylesheet" href="${escapeAttribute(asset.href)}" data-wordpress-static-style-source="${escapeAttribute(asset.sourceHash)}" />`;
  const deferred = asset.deferredHref
    ? hasRuntime
      ? `<link rel="stylesheet" href="${escapeAttribute(asset.deferredHref)}" media="print" data-wordpress-deferred-style /><noscript><link rel="stylesheet" href="${escapeAttribute(asset.deferredHref)}" /></noscript>`
      : `<link rel="stylesheet" href="${escapeAttribute(asset.deferredHref)}" />`
    : "";
  return html.replace("</head>", () => `    ${critical}${deferred}\n  </head>`);
}

export async function fetchDevelopmentScripts(endpoint, siteUrl, fetchImpl = fetch) {
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(siteUrl ? { Origin: new URL(siteUrl).origin } : {}),
    },
    body: JSON.stringify({ query: "query StorefrontStaticGenerationConfig { funkycommerceStaticGenerationConfig }" }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`GraphQL returned HTTP ${response.status}`);
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join("; "));
  const serialized = payload.data?.funkycommerceStaticGenerationConfig;
  if (typeof serialized !== "string") throw new Error("Static-generation configuration is unavailable");
  const config = JSON.parse(serialized);
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("Static-generation configuration must be an object");
  }
  for (const key of ["gtmContainerId", "headScripts", "bodyScripts", "footerScripts"]) {
    if (config[key] != null && typeof config[key] !== "string") {
      throw new Error(`Static-generation ${key} must be a string`);
    }
  }
  return config;
}
