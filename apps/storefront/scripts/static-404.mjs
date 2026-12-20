const CMS_404_SLUG = /^(404|4o4)(-\d+)?$/i;

export const NOT_FOUND_ASSET_RULES = [
  "/assets/*  /404.html  404",
  "/.well-known/*  /404.html  404",
  "/icons/*  /404.html  404",
  "/assistant-model/*  /404.html  404",
];

export function isCmsNotFoundRoute(route) {
  if (route?.type !== "Page") return false;
  const last = String(route.path || "").split("/").filter(Boolean).pop() || "";
  return CMS_404_SLUG.test(last);
}

// Picks the editable CMS 404 page for a language, falling back to the default language.
export function selectCmsNotFoundRoute(routes, language, defaultLanguage) {
  const candidates = routes.filter(isCmsNotFoundRoute);
  return candidates.find((route) => route.lang === language)
    || (language === defaultLanguage ? candidates.find((route) => !route.lang) : undefined)
    || null;
}

export function cmsNotFoundRouteRules(routes, languageCodes, defaultLanguage) {
  const languagesWithPages = new Set(
    languageCodes.filter((language) => selectCmsNotFoundRoute(routes, language, defaultLanguage)),
  );
  return [...new Set(routes.filter(isCmsNotFoundRoute).flatMap((route) => {
    const path = route.path;
    if (typeof path !== "string" || !/^\/[^\s?#*]+$/.test(path) || path.includes("..")) return [];
    const target = route.lang !== defaultLanguage && languagesWithPages.has(route.lang)
      ? `/${route.lang}/404.html`
      : "/404.html";
    return [`${path.replace(/\/+$/, "")}  ${target}  404!`];
  }))];
}

export function renderNotFoundSeoHead(siteName) {
  const name = escapeHtml(siteName || "Home");
  return `<title data-storefront-seo>404 · ${name}</title>
    <meta data-storefront-seo name="apple-mobile-web-app-title" content="${name}" />
    <meta data-storefront-seo name="robots" content="noindex, nofollow" />`;
}

// Language roots and the CMS-less "homepage" alias must never serve the app shell.
export function homepageAliasRules(languageCodes) {
  const prefixes = ["", ...languageCodes.map((code) => `/${code}`)];
  return prefixes.flatMap((prefix) => [
    `${prefix}/homepage  /404.html  404!`,
    `${prefix}/homepage/*  /404.html  404!`,
  ]);
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]
));

export function renderFallbackNotFoundHtml({ siteName, themeCss, homePath = "/", lang = "en", iconUrl = "" }) {
  const name = escapeHtml(siteName || "Home");
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>404 · ${name}</title>${iconUrl ? `\n    <link rel="icon" href="${escapeHtml(iconUrl)}" />` : ""}
    <style>
      ${themeCss || ""}
      *{box-sizing:border-box}
      body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:rgb(var(--brand-50,248 250 252));color:rgb(var(--brand-950,15 23 42))}
      main{max-width:480px;text-align:center;padding:48px 32px;border-radius:var(--theme-radius,16px);background:#fff;box-shadow:0 20px 50px -20px rgb(var(--brand-600,79 70 229) / .35)}
      .code{margin:0;font-size:72px;font-weight:800;line-height:1;background:linear-gradient(135deg,rgb(var(--brand-gradient-from,var(--brand-500,99 102 241))),rgb(var(--brand-gradient-to,var(--brand-700,67 56 202))));-webkit-background-clip:text;background-clip:text;color:transparent}
      h1{margin:16px 0 8px;font-size:24px}
      p{margin:0 0 24px;opacity:.7}
      a{display:inline-block;padding:12px 24px;border-radius:999px;background:rgb(var(--brand-600,79 70 229));color:#fff;font-weight:600;text-decoration:none}
    </style>
  </head>
  <body>
    <main>
      <p class="code">404</p>
      <h1>Page not found</h1>
      <p>The page you are looking for does not exist or has moved.</p>
      <a href="${escapeHtml(homePath)}">Back to ${name}</a>
    </main>
  </body>
</html>
`;
}
