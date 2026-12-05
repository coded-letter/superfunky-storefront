import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const headerSource = readFileSync(new URL("HeaderMockup.tsx", import.meta.url), "utf8");
const searchSource = readFileSync(new URL("SearchAutocomplete.tsx", import.meta.url), "utf8");

test("all header menu variants use native navigation for file links", () => {
  assert.equal((headerSource.match(/reloadDocument=\{isNativeMenuHref\(item\.href\)\}/g) || []).length, 6);
  assert.match(headerSource, /return isExternalHref\(href\) \|\| isStaticAssetPath\(href\)/);
});

test("all header action visibility controls also govern the mobile drawer", () => {
  for (const control of [
    "showSearch",
    "showAccountLink",
    "showReadingListLink",
    "showWishlistLink",
    "showCartIcon",
  ]) {
    assert.match(headerSource, new RegExp(`${control}=\\{${control}\\}`));
    assert.match(headerSource, new RegExp(`\\{${control} \\?`));
  }

  assert.match(headerSource, /headerIcons=\{headerIcons\}/);
  assert.match(headerSource, /headerIconMedia=\{headerIconMedia\}/);
  assert.match(headerSource, /specialPagePaths=\{specialPagePaths\}/);
  assert.match(headerSource, /specialPagePaths\?: HeaderMockupProps\["specialPagePaths"\]/);
  assert.match(headerSource, /specialPagePaths\?\.readingList \|\| "\/reading-list"/);
});

test("overlay search uses translated labels", () => {
  assert.match(headerSource, /aria-label=\{t\("search\.title"\)\}/);
  assert.match(headerSource, /\{t\("search\.title"\)\}<\/h2>/);
  assert.match(headerSource, /aria-label=\{t\("search\.close"\)\}/);
  assert.doesNotMatch(headerSource, /aria-label="Search"/);
});

test("expandable search is focusable when open and does not clip its results", () => {
  assert.match(headerSource, /isSearchExpanded \? "w-72 overflow-visible opacity-100"/);
  assert.match(headerSource, /inert=\{isSearchExpanded \? undefined : ""\}/);
  assert.match(headerSource, /inert=\{isOpen \? undefined : ""\}/);
  assert.match(headerSource, /autoFocus=\{isSearchExpanded\}/);
  assert.match(searchSource, /if \(autoFocus\) inputRef\.current\?\.focus\(\)/);
});

test("cart dropdown visibility is shared with storefront cart feedback actions", () => {
  assert.match(headerSource, /isDropdownOpen: isCartDropdownOpen/);
  assert.match(headerSource, /toggleDropdown: toggleCartDropdown/);
  assert.match(headerSource, /onClose=\{closeCartDropdown\}/);
  const productCardSource = readFileSync(new URL("../catalog/ProductCard.tsx", import.meta.url), "utf8");
  const quickViewSource = readFileSync(new URL("../catalog/ProductQuickViewModal.tsx", import.meta.url), "utf8");
  for (const source of [productCardSource, quickViewSource]) {
    assert.match(source, /cartTriggerVariant === "dropdown" \? openDropdown\(\) : openDrawer\(\)/);
    assert.match(source, /onClick: openCart/);
  }
});

test("only the full-width search variant renders the permanent desktop field", () => {
  assert.match(headerSource, /\{showSearch && searchVariant === "full-width" \? \(/);
  assert.doesNotMatch(headerSource, /\{showSearch && searchVariant !== "expandable" \? \(/);
});

test("same-page fragment navigation closes mobile overlays before anchor scrolling", () => {
  assert.match(
    headerSource,
    /useEffect\(\(\) => setIsMenuOpen\(false\), \[location\.hash, location\.pathname, location\.search\]\)/,
  );
});

test("top-level fragment links highlight only the section in active view", () => {
  assert.match(headerSource, /const \[activeFragmentHref, setActiveFragmentHref\] = useState<string \| null>\(null\)/);
  assert.match(headerSource, /activeFragmentHref === item\.href/);
  assert.match(headerSource, /window\.addEventListener\("scroll", updateActiveFragment/);
  assert.match(headerSource, /\.filter\(\(\{ rect \}\) => rect\.bottom > headerHeight && rect\.top < window\.innerHeight\)/);
  assert.match(headerSource, /const activeHref = activeSection\?\.href \?\? null;\s*setActiveFragmentHref\(activeHref\)/);
  assert.doesNotMatch(headerSource, /\}, null\) \?\? sections\[0\]/);
});

test("scrollspy replaces only observed section hashes without growing browser history", () => {
  assert.match(headerSource, /const sectionHashes = new Set\(\s*sections\.map/);
  assert.match(headerSource, /const nextHash = activeHref \? new URL\(activeHref, window\.location\.href\)\.hash : ""/);
  assert.match(headerSource, /sectionHashes\.has\(window\.location\.hash\)/);
  assert.match(headerSource, /window\.history\.replaceState/);
  assert.doesNotMatch(headerSource, /window\.history\.pushState/);
});

test("header supports stacked, true single-row, centered, and floating island arrangements", () => {
  assert.match(headerSource, /export type HeaderArrangement = "classic" \| "single-row" \| "centered" \| "island"/);
  assert.match(headerSource, /arrangement === "centered"/);
  assert.match(headerSource, /arrangement === "single-row" \|\| arrangement === "island"/);
  assert.match(headerSource, /hasInlineDesktopNavigation && desktopNavigation/);
  assert.match(headerSource, /top-2\.5 w-\[calc\(100%_-_20px\)\]/);
  assert.match(headerSource, /grid-cols-\[1fr_auto_1fr\]/);
});

test("island centers its desktop menu without changing wrapping or other arrangements", () => {
  assert.match(
    headerSource,
    /arrangement === "centered" \|\| arrangement === "island" \? "justify-center" : hasInlineDesktopNavigation \? "justify-start" : "-ml-3\.5"/,
  );
  assert.match(
    headerSource,
    /hasInlineDesktopNavigation \? "flex-nowrap" : "flex-wrap"/,
  );
});
