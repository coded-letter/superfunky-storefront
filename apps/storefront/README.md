# Storefront mockup app

Run locally:

```bash
npm install
npm run dev
```

Default URL:

`http://127.0.0.1:4173`

## Local development with CMS Tailwind classes

Configure either the signed source API (`CMS_TAILWIND_SOURCE_API_URL`,
`STOREFRONT_ARTIFACT_SIGNING_SECRET`, and `VITE_SITE_URL`) or
`VITE_CMS_TAILWIND_MANIFEST_URL` in `apps/storefront/.env.local`. Then run this from
`workspace/frontend`:

```bash
pnpm dev:cms
```

The command requires a valid CMS source or manifest and completes extraction before
starting Vite. It fails rather than silently starting with only the stable contract.
Development mode keeps its incremental index under the ignored `.tailwind/` directory,
so it does not overwrite the deployment index in `public/`.

After saving CMS content, run `pnpm --filter @funky/storefront audit:cms-tailwind` from
a second terminal. Tailwind/Vite watch the generated
`apps/storefront/.tailwind/cms-content.html` file and refresh compiled CSS when it
changes. This is a manual refresh, not CMS polling; rerun extraction after content
changes, and restart Vite if it does not detect a generated-file change.

## Static production routes

`pnpm run build` creates route-specific HTML entries for stable storefront routes.
When `VITE_GRAPHQL_ENDPOINT` is configured, the build also paginates through public
content nodes, taxonomy terms, and authors to generate entries for their CMS URLs.
Storefront-owned discovery also generates public creator/collaborator profiles and
one archive for every non-empty community tag. Directory landing pages are generated
at `/product-brand`, `/author`, `/community-author`, and `/community-tag`.
Free shell and blog profiles retry the standard page, post, category, tag, and author
connections when a plugin breaks the generic WordPress route connections. Builds fail
instead of publishing a stable-route-only sitemap when complete route discovery remains
unavailable.

For multilingual sites, runtime route discovery uses the languages reported by
WordPress to resolve translated application pages such as the posts index. Nested
CMS page paths are resolved as pages unless their date segments match a post permalink.

Author and public community biographies use the optional WordPress GraphQL
`User.storefrontDescription(language: String!)` field when available. Sites using
Polylang must register and translate the biography strings in WordPress; when a
translation or the field is unavailable, the original biography is used.

Set `VITE_SITE_URL` to the public origin during the build (for example,
`https://shop.example.com`) to add absolute canonical URLs to generated pages.
The generated `dist/static-routes.json` records every static entry for deployment
and cache-invalidation tooling.

Links to WordPress media-library uploads (including PDF, Office documents, archives,
images, and other file types) are served through generated Netlify proxy rules.
Embedded PDF and GLB assets use the same proxy; other embedded media retains its
original URL. For a subdirectory installation, set `VITE_GRAPHQL_ENDPOINT`
to the endpoint within that installation, for example
`https://wordpress.example/aqua-bar-wp/graphql/`. Both generated media links and
existing `/wp-content/uploads/` URLs then proxy to that installation's uploads
directory. The original filenames, including any numeric suffix, are preserved;
the files remain on WordPress and are not copied into the storefront build.

Posts with a named first category and a resolvable category URL identify that category
as a shared `CreativeWorkSeries` in Article JSON-LD. Article ratings are not presented
as ratings of the whole category. Posts without a usable first category omit the series.
Article headlines use the post title independently of custom SEO and social titles.
Pages without an SEO-plugin breadcrumb trail use their visible Home/page trail for
structured data. Language alternates do not infer an `x-default` destination.
When no SEO description is set, pages use the first suitable text paragraph when
available; scripts, hidden paragraphs, and paragraphs containing shortcodes are skipped.
Custom header, body-start, and footer scripts are injected into generated route and
fallback documents at build time; rebuild after changing those settings.

Static product, product-taxonomy, page, and post snapshots expose image URLs to the
browser immediately. The first four images and the selected priority image load eagerly;
the browser natively lazy-loads the rest according to its viewport. Only the priority
image receives high fetch priority. Original-image fallback is retained if optimization
fails. This limits eager requests without depending on JavaScript to activate images.

The same route inventory powers the visitor-facing `/sitemap` directory and the
crawler-facing `/sitemap.xml`. Every public CMS route remains listed even when a
site-wide SEO plugin applies temporary `noindex` metadata; that metadata is still
rendered on the route itself. Transactional routes such as account, cart, checkout,
authentication, and order confirmation remain generated for direct navigation but
are excluded from both public sitemap surfaces. Set `VITE_SITE_URL` (or the hosting
provider's `URL`) so sitemap locations use the production storefront origin.

The storefront-generated `/sitemap.xml` is authoritative for public frontend routes.
The WordPress sitemap index is mirrored separately as `/wp-sitemap.xml`; it does not
overwrite the storefront sitemap during postbuild.

The WordPress Control Center provides a manual deployment webhook action. In legacy
build-webhook mode, Pro users may also enable periodic builds through WP-Cron. Saving
settings or editing content does not trigger an immediate deployment.

Public post, product, and taxonomy data is included in generated route hydration assets for
legacy webhook builds as well as static-first builds. The storefront keeps generated page, post,
product, and archive content visible while interactive content loads. WordPress-rendered post artifacts
can reuse a matching build seed through the generated post hydration manifest. The
post ID and modification time must match; older artifacts without a comparable
timestamp, changed posts, and missing assets fall back to live data. Post data is
revalidated in the background. This post match does not establish that all related
data, such as comments or SEO, is unchanged.

Product brand archives use the same generated seeds and background commerce refresh
as product categories and tags, including canonical `/product-brand/` archive paths.
For single-language stores, the build also discovers brand permalinks from the WooCommerce
Store API when GraphQL does not expose them. Store API product discovery is paginated.
Configured SVG and ICO favicons and Apple touch icons are included in generated pages,
the fallback shell, and root icon rewrites; the general branding icon remains the fallback.
With a matching theme, content search uses the theme's bounded public title-and-slug
endpoint while taxonomy and profile suggestions retain their existing search providers.
Older themes fall back to their legacy search, which may search content bodies.
Product JSON-LD retains the last known offer during hydration or a failed refresh and
updates when fresh product data arrives. Like visible saved prices, that offer can be
stale until revalidation; checkout still verifies current cart prices.
Product structured data includes known featured and gallery images without assuming
item condition. Its `productID` uses the SKU when present and the canonical product
URL otherwise; this does not assert a GTIN or manufacturer part number. Article and
author profile details are shared between static and
interactive rendering. Breadcrumb schema uses storefront URLs and falls back to the
visible trail when the CMS provides no complete SEO trail. Newly generated WordPress
artifacts mark their SEO tags for replacement when the storefront takes over; existing
artifacts need regeneration to receive the marker.
WordPress product artifacts also expose known brand, review rating, images, stock and
priced variation ranges in Product structured data.
Post ratings remain visible on the page but are not attached to an Article or to an
invented CreativeWorkSeries in structured data. Product ratings are unaffected.

### Checkout delivery estimates

For a WooCommerce shipping zone, edit an individual shipping method and optionally
enter both minimum and maximum delivery times in business days, including handling.
Leave both blank to omit the estimate. The estimate travels with the selected
shipping rate and is saved as shipping-item metadata on the order; the checkout
confirmation also displays the selected estimate. Checkout formats configured
ranges in the selected storefront language, including Control Center UI-string
overrides. Order metadata uses the WordPress locale.

Checkout retains the current shopper's in-memory cart while checking the Store API
every five minutes in a visible, idle checkout. Estimates changed in these settings
invalidate WooCommerce's shipping cache. Other shipping plugins control their own
rate caching, so their changes may not appear immediately. Rates are never shared
between shoppers; WooCommerce remains authoritative at checkout.

WordPress product and taxonomy artifacts cannot yet reuse build hydration seeds.
Their artifact revision is an invalidation queue target, not a consistent snapshot
identifier: changes are collected before the debounced revision advances, workers
may render after their target revision was assigned, and the revision endpoint can
be cached by shared caches. Build seeds currently use revision zero. Equal revision
numbers alone must not be used to match these separately generated payloads. Safe
full-model handoff requires a versioned snapshot contract covering all route data and its
dependencies, including changes during rendering, as well as site, shell, route,
locale, type, and identity checks. Artifact HTML remains visible while live data
loads. When the React product or product-taxonomy route activates before its live
response, it can show a separate limited preview from the initial artifact: title,
plain description, image, and local product links only. It checks shell, route,
language, entity identity, and type. The document and shell are assumed to come from
the same site; the payload does not independently prove site identity. The preview
can be stale, including deleted content and archive membership. It is replaced by
the complete live response or by the normal not-found page for a missing entity.
On failure it remains visible with an error and retry; it never enables cached prices,
stock, variations, or purchasing. Query-string routes, invalid or mismatched payloads
fall back to ordinary loading. This does not fetch a field-level delta or validate a
source snapshot.
On generic product and product-taxonomy routes, a validated artifact can provide a
route-type hint for starting the live commerce request while route discovery is
still running. The hint is never used as product or archive data. Pending live
requests are shared only for the same route identity and language and discarded on
completion; when the hint is absent, unrecognized or fails, ordinary loading
continues. Snapshot-matched full-model handoff remains disabled.

The shared snapshot-envelope matcher is an isolated, inactive first step. It checks
the public artifact identity, route kind, entity ID, expected cache key, snapshot
ID, exact seed bytes, expiration, and basic seed identity. A caller must also supply
a full model validator; the matcher rejects a seed when that validator rejects it.
It returns only the
selected cache entry, not other entries in the asset. This is not a provenance or
complete model validation: matching IDs and hashes cannot establish that source
data stayed unchanged while either document was generated. It is not connected to
builds, artifact generation, or runtime hydration. A producer must first capture
the artifact and complete seed from the same consistent source snapshot, including
external data and plugin-provided fields, or explicitly decline to issue a binding.
The eventual consumer must validate the full model and retain immediate commerce
revalidation before enabling the handoff. Unverifiable sources and old artifacts
must continue to use live loading.

Commerce shortcode portals activate near the viewport
and request the shared catalog only when a consumer mounts. Cached catalog data is
refreshed immediately on activation so prices and stock are updated; checkout uses
the live WooCommerce cart and validates its own totals.
After a successful live refresh, the response no longer inherits the build seed's
freshness metadata. If the artifact revision check fails, the storefront logs the
failure and attempts a live refresh instead. Prefix invalidation also prevents
older in-flight requests from repopulating the shared cache; callers already waiting
on those requests can still receive their original responses.
Product-detail pages and product taxonomy archives keep the saved presentation, including
prices, stock and the normal product grid, while refreshing, without claiming that a price
has changed before it is checked. Stock and prices shown during this period are snapshots;
purchase and external-product actions remain usable while refresh runs. Missing prices
cannot be added to the cart, and refresh failures are shown explicitly. WooCommerce
revalidates the cart for checkout; the customer must review and resubmit if the
displayed checkout prices or totals differ from the current backend cart.
When both the saved and verified values include a comparable positive numeric price for
the same simple product, a changed price is announced on the page or archive. The
notice is intentionally omitted for variable products, missing prices, and product
currency overrides, where a saved and current displayed price cannot be compared safely.
It is not persisted and may be missed if prefetch completed before the page mounted.
For a matching cached simple product, a small interactive GraphQL query verifies
identity, price, stock, price behavior, currency overrides and the IDs of up-sells
and cross-sells. Changed or unavailable recommendation links fall back to the full
product loader. Archives with up to 24 cached simple products verify their taxonomy identity,
complete membership and card data together in one bounded query; a mismatch falls back
to the full archive loader. Commerce route prefetch shares this verification with the
page and can reuse a matching result for five minutes. Active product and archive pages
refresh again at five-minute intervals. The full product or archive refresh follows after ten seconds
to update descriptions, recommendation details and archive membership. Saved
recommendations remain visible during refresh; their details are snapshots until the
full refresh succeeds. Its shared scheduling notifies all mounted
consumers and skips speculative full loads when no consumer remains. Missing fields, mismatched identities, unsupported
types, oversized archives and GraphQL errors fall back to the full loader. Without a
valid seed, a cold page still requires a network round trip to load its product data.
The full refresh is not skipped based on artifact revisions, which do not yet establish
an authoritative content snapshot.
Product-detail and archive GraphQL requests take priority over queued background
requests in the browser, without increasing the concurrency limit. Archive GraphQL
pagination and Store API enrichment also run concurrently after the term is resolved.
Browser Performance measures expose the most recent anonymous GraphQL queue wait,
lightweight refresh or rejection, full fallback, and commerce control verification as
`storefront:graphql-queue-wait`, `storefront:commerce-lightweight-refresh`,
`storefront:commerce-lightweight-fallback`, `storefront:commerce-full-fallback`, and
`storefront:commerce-controls-verified`. Verification timing starts when the page
component renders; it does not include work completed by an earlier prefetch and does
not imply an out-of-stock item is purchasable. Measures are not sent to analytics.
External static hydration assets have a two-second startup budget and a separate
15-second fetch deadline. Assets that arrive after the startup budget do not overwrite
newer runtime data; the application continues with inline seeds and live loading.
Newly generated WordPress product and archive artifact
HTML also omits visible snapshot prices and availability. Product structured-data offers
remain build-time snapshots for SEO and can be stale until the next generation.
Confirmed missing pages, posts, products, archives, and profiles use the localized CMS
404 page when available, otherwise a built-in noindex fallback. Transport errors are
shown separately. Netlify rules return HTTP 404 for discovered CMS 404 page URLs
and known missing-asset paths; generated CMS 404 documents are noindex and do not
inherit the editable page's canonical URL. For client-resolved routes, the host's SPA rewrite can still return
HTTP 200 before the application resolves a missing route; a real HTTP 404 requires a
host or artifact response that can determine the route status. The catch-all remains
enabled so routes created since the last build and client-only routes remain reachable.

## WooCommerce compatibility

Product category, tag, and brand archives can supplement empty or incomplete
WooGraphQL product connections with products and taxonomy assignments from the
public WooCommerce Store API. Category archives use WooCommerce's category filter
when the term ID is available, including products assigned to child categories
and default categories omitted from individual product records. Product pages and
catalog review shortcodes also use Store API reviews when their GraphQL review data
is unavailable. GraphQL
data remains authoritative when present; optional enrichment failures are
logged and do not discard it. In multilingual storefronts, fallback archive
products and catalog reviews are restricted to the selected language's route.
The Store API routes must be publicly reachable from both the build host and
the storefront for these fallbacks to work.
If optional catalog or archive enrichment fails during prerendering, the incomplete
hydration seed is omitted so the storefront can retry loading it at runtime.
After three route-seed transport timeouts, the build stops starting additional optional
route seeds. Three incomplete archive enrichments stop additional optional archive
seeds, without blocking product or post seeds; already completed seeds are retained.
This limits additional load on an unhealthy backend but does not guarantee that shell
registration will succeed. Artifact proxy deployments still fail closed if shell
registration fails, rather than publishing redirects to an unregistered shell.

## Tailwind utilities in WordPress content

Before Vite, the production build runs `scripts/generate-cms-tailwind-content.mjs`.
WordPress remains passive: content saves perform no Tailwind extraction, indexing,
aggregation, publication, or cron work. The build uses signed, read-only, bounded source
queries and performs all extraction and validation in Node.

Each successful deployment publishes
`/.well-known/funkycommerce-tailwind-index.json`. The next build compares its per-source
versions with the WordPress inventory, reuses unchanged class shards, fetches at most ten
changed source bodies per request, and removes deleted or unpublished sources. An
unchanged warm build uses no content-body request. The index is published only with a
successful deployment, so failed builds leave production unchanged.

The index also records the extraction-policy revision. A policy upgrade re-reads each
eligible source once so previously unsupported utilities can be discovered even when the
CMS content itself has not changed. Inventory pages and source batches are serialized
with a short cooldown to keep this one-time migration bounded on small backends.

Media attachments are excluded because their stored fields do not render utility classes
in storefront content. During the explicit first-deployment bootstrap, a validated local
index resumes a failed later build stage without downloading unchanged source bodies again.

Set `CMS_TAILWIND_BOOTSTRAP=true` only for the first deployment, when production has no
index yet. Remove the flag after that deployment; a missing production index then fails
the build rather than silently rebuilding every source.

Inventory pages request at most 100 records. Source responses are capped at ten records,
512 KiB per source, and 1 MiB total. Requests are sequential and retry once only for
non-timeout transport, rate-limit, or server failures; timed-out requests never overlap
with an automatic retry. Successful requests have no artificial delay.
The build never falls back to crawling GraphQL content.

Editors may use simple utilities from reviewed Tailwind families and supported
responsive/state variants. Permitted arbitrary values include numeric dimensions,
border radii, opacity, aspect ratios, integer stacking/order, and hex colors, including
`from`, `via`, and `to` gradient stops. Arbitrary
selectors, URLs, transforms, shadows, CSS declarations, unsupported variants, malformed
brackets, excessive output, and non-ASCII tokens are rejected. Never add a broad regex
safelist.

WordPress block classes such as `wp-block-*`, `has-*`, `is-layout-*`, and alignment
classes are not Tailwind utilities. They continue to use WordPress global/block styles
and the storefront compatibility CSS. The production build does not render blocks,
execute shortcodes, or fetch CSS or JavaScript from CMS content for Tailwind extraction.

Backend critical custom CSS is included once in the render-blocking static WordPress
stylesheet, after WordPress global and block styles. Deferred custom CSS is emitted in
a separate stylesheet and activated after load or a short timeout. If the static
stylesheet is unavailable during hydration, temporary runtime styles are removed
when it finishes loading.

## Public component selectors

SuperFunky-rendered components expose stable, semantic CSS hooks in the reserved
`sf-` namespace. Use component classes such as `.sf-header`, `.sf-product-card`,
`.sf-hero`, and `.sf-shortcode-categories` for custom CSS; Tailwind utilities and
WordPress classes are implementation details rather than customization contracts.
Every rendered shortcode has both `.sf-shortcode` and a normalized
`.sf-shortcode-<name>` wrapper, including its loading, empty, and error states.

Static IDs are limited to composition-guaranteed singleton landmarks such as
`#sf-header`, `#sf-footer`, and `#sf-404`. Repeatable cards, sliders, grids, modal
instances, and shortcode instances intentionally use classes only to prevent
duplicate IDs. Generated IDs used by `aria-controls`, labels, dialogs, and other
accessibility relationships are not styling hooks. Existing `funky-*` classes
remain available for backward compatibility, but new customizations should use
`sf-*`.

Layout Studio owns the storefront shell and standard CMS content geometry from the initial
render. WordPress `theme.json` `contentSize`/`wideSize`, nested `main`/`container` wrappers,
and wrapper width styles cannot resize that shell. For editors, unaligned blocks use the
normal Layout Studio content column; **Wide width** may reclaim the shell's inner width
(the theme max width minus its responsive 16/24/32px gutters); and **Full width** reaches
both document/viewport edges. A full Group or Cover keeps its background/media edge-to-edge.
Add Gutenberg `is-layout-constrained` or `has-global-padding` to that full block when its
ordinary direct children need the same safe gutters; do not add padding to the media itself.
A Full block nested directly in Full stays at 100% (no second breakout), while Wide inside
Full returns to the controlled shell-inner cap. WordPress continues to own typography,
colours, block spacing, columns, media height/aspect/object-fit, and bounded widget sizing.
Homepage application sections and product layouts are outside this CMS scope.

The generated class set is a build artifact, so publishing or changing a CMS-authored
utility requires a storefront rebuild. Keep the site's Netlify `WordPress` build hook
configured in Control Center; public-content saves already trigger that hook after the
existing one-minute debounce. Hook URLs stay in WordPress and Netlify and must not be
committed. If an internal preview site is not managed by `sites.json`, configure its
credential-free `VITE_GRAPHQL_ENDPOINT` directly in the hosting provider.

For Cloudflare Pages deployments of the open-source workspace, build from the
repository root with `pnpm build` and publish `apps/storefront/dist`. The exported
root `wrangler.jsonc` identifies that directory as the Pages application. When no
backend endpoint is configured, the storefront uses the public
`https://dev.superfunky.pro/graphql` reference backend.

## CMS code and bundled behaviors

Custom HTML blocks marked with `data-wp-block-html="css"` or
`data-wp-block-html="js"` retain their editor-authored CSS and JavaScript. Editor scripts
are activated after React inserts the content, including scripts added by later route or
data updates. Inline, external HTTPS, classic, and module script attributes are preserved.
This is a trusted-publisher capability: code published through WordPress runs with the
same page privileges as bundled code.

Inline event handlers, `srcdoc`, and `javascript:`/`vbscript:` URLs are still removed.
WordPress-enqueued JavaScript is still ignored; executable editor integrations should use
the native Custom HTML JavaScript block. Interactive content can also request a bundled
behavior from `src/lib/cmsBehaviors.ts` with
`data-funky-behavior="<approved-id>"`. Approved IDs are:

- `docs-navigation` for sidebar state, active-page highlighting, the mobile menu,
  heading anchors, scroll-spy links, and the header offset;
- `homepage-location` for the accessible Superfunky location card and Google Maps link;
- `homepage-newsletter-trigger` for routing the CMS waitlist button to the bundled,
  backend-connected newsletter dialog instead of maintaining a duplicate CMS form; and
- `homepage-orbital` for finite, CSP-safe pointer tilt and orbit animation.

The single-location homepage does not load Google Maps JavaScript: a directions link is
more accessible, needs no exposed browser key, and avoids an external dependency without
an immutable integrity artifact. The typed locations shortcode remains the application
renderer for pages that genuinely need searchable multi-location maps.

The storefront also recognizes existing known DOM shapes while deployed WordPress content
is migrated. Warnings never include script bodies: executable-attribute warnings report
only blocked counts, unknown behavior warnings name only the rejected ID, and WordPress
enqueue warnings name only the ignored registered handle. Add a typed registry entry and
regression tests before publishing another bundled behavior.

## Internal links in CMS content

Storefront and CMS-authored anchors are handled centrally. Relative links, links on the
storefront origin, and public content links on the configured WordPress origin use
client-side navigation. Intent (pointer hover, keyboard focus, or touch) prefetches the
same route data the destination renders. Editors should keep normal links as ordinary
`<a href="…">` markup; dynamically inserted anchors work without a behavior ID.

Native browser behavior is retained for external origins, `mailto:`/`tel:` links,
downloads, non-`_self` targets, `rel="external"`, and same-page/hash-only anchors. Add
`data-funky-native-link` to an anchor when a same-storefront URL intentionally requires
a document navigation. WordPress admin, login, REST, GraphQL, and XML-RPC URLs are never
treated as storefront content links.

### CMS styles and Content Security Policy

React theme variables, measured navigation geometry, WordPress block markup, and editor
widgets legitimately create style attributes and runtime `<style>` elements. The generated
Netlify CSP therefore permits inline Custom HTML CSS and JavaScript, evaluated JavaScript,
HTTPS script sources and connections, WSS connections, HTTPS frames, and HTTPS/blob
workers. Inline event-handler attributes remain disabled with `script-src-attr 'none'`.

Before CMS HTML reaches `dangerouslySetInnerHTML`, its style attributes are reduced to a
finite presentation allowlist. Bounded dimensions, spacing, Gutenberg flex basis, progress
widths, colours, radius, borders, and shadows are retained. URL-bearing CSS, imports,
expressions, browser bindings/behaviors, CSS escapes/control characters, unsupported
properties, oversized dimensions, fixed/sticky/absolute positioning, insets, and z-index
are removed. Application-owned React styles and trusted theme-generated styles use their
typed paths instead of this content sanitizer.

WordPress Global Styles remain authoritative for Text, Links, Headings (including
individual H1-H6 settings), Captions, and Buttons. The native Small, Medium, Large, and
Extra Large presets retain WordPress's generated fluid values. A block-level preset or
custom value overrides the global element default. Supported native typography controls
include font family and size, style and weight, line height, letter spacing, text
alignment, decoration, indentation, transform, text columns, writing mode, and drop caps.
Default WordPress buttons inherit the current Layout Studio `--theme-radius`; explicit
block radius controls remain authoritative.

After deployment, operators can verify the response policy without credentials:

```bash
pnpm --filter @funky/storefront audit:csp -- https://storefront.example/en/
```

The audit fails if inline permission appears outside style directives. Browser QA should
also listen for `securitypolicyviolation` while loading the homepage, opening navigation
and newsletter UI, and visiting a CMS documentation page. Violations raised inside Stripe,
Spotify, or other cross-origin iframe documents belong to that framed origin and cannot be
controlled by the parent storefront CSP.

## Standalone deployments

The repository root is the pnpm workspace. For Cloudflare Pages, use `pnpm build`
and publish `apps/storefront/dist`; the included `wrangler.jsonc` identifies that
directory as the application so Cloudflare does not need to guess between packages.

Configure the public `VITE_GRAPHQL_ENDPOINT` in your hosting provider for normal static
content generation. Tailwind always includes a reviewed local utility contract. Sites
using the Superfunky Headless theme may additionally configure its credential-free
`VITE_CMS_TAILWIND_MANIFEST_URL`; the build downloads that static file once and never
crawls CMS content. To build the reference site, set the GraphQL endpoint to
`https://dev.superfunky.pro/graphql`. Development uses that reference when omitted.
Build-hook URLs and provider credentials must never be committed.

The production generator also consumes the Control Center's public static-generation
configuration. It creates or removes the sitemap, custom robots file, `llms.txt`,
`llms-full.txt`, AI brand/product/ranking/FAQ/defence files, the optional ARD manifest
at `/.well-known/ard.json`, Apple merchant
association, redirects, approved security headers, GTM and reviewed head/body scripts,
and public build metadata. Deployment webhook URLs are deliberately never exposed
through GraphQL.

Netlify `_redirects` entered in the Control Center are written first, in their configured
order, ahead of generated redirects, rewrites, and the SPA fallback. Full HTTP(S) source
URLs are supported for domain redirects. Rebuild the storefront after changing these rules.

The Vite development server also fetches the configured backend's GTM and head, body,
and footer scripts for each HTML request. They execute locally, including any tracking
scripts, so use the backend's tracking configuration carefully during development.
Reload the page after saving changes. If discovery fails, Vite logs a warning and serves
the page without those scripts. Production sites require a storefront rebuild after
the settings change.

For Apple Pay domain verification, paste the complete downloaded
`apple-developer-merchantid-domain-association` document into the Control Center rather
than entering only the Merchant ID. The build writes those bytes unchanged. When that
setting is empty, a non-empty file at `public/.well-known/` is used as the deployment
fallback; when neither source is configured, the well-known URL returns 404 instead of
the SPA document.
