import assert from "node:assert/strict";
import test from "node:test";
import { staticImageLoadingAttributes, staticImageLoadingOptions } from "./static-image-loading.mjs";

test("native lazy images retain their sources; only the priority image gets high priority", () => {
  const attrs = ' src="/photo.webp" srcset="/small.webp 400w, /photo.webp 800w" decoding="async"';
  const eager = staticImageLoadingAttributes(attrs, { priority: false, eager: true });
  assert.match(eager, / src="\/photo\.webp"/);
  assert.match(eager, / srcset=/);
  assert.match(eager, / loading="eager"/);
  assert.doesNotMatch(eager, /data-prerender-src|fetchpriority="high"/);
  assert.match(staticImageLoadingAttributes(attrs, { priority: false, eager: false }), /data-prerender-src=/);
  const lazy = staticImageLoadingAttributes(attrs, { priority: false, eager: false, nativeLazy: true });
  assert.match(lazy, / src="\/photo\.webp"/);
  assert.match(lazy, / srcset=/);
  assert.match(lazy, / loading="lazy"/);
  assert.doesNotMatch(lazy, /data-prerender-src|fetchpriority="high"/);
  assert.match(staticImageLoadingAttributes(attrs, { priority: true, eager: true }), /fetchpriority="high"/);
  const originalLazy = staticImageLoadingAttributes(' src="/photo.webp" loading=lazy fetchpriority=low', { priority: false, eager: true });
  assert.equal((originalLazy.match(/loading=/g) || []).length, 1);
  assert.match(originalLazy, /loading="eager"/);
  assert.doesNotMatch(originalLazy, /fetchpriority/);
});

test("large archives bound eager images and keep a later priority image eager", () => {
  const images = Array.from({ length: 100 }, (_, index) =>
    staticImageLoadingAttributes(' src="/item.webp"', staticImageLoadingOptions(index, index === 8, true)));
  assert.equal(images.filter((image) => image.includes('loading="eager"')).length, 5);
  assert.equal(images.filter((image) => image.includes('loading="lazy"')).length, 95);
  assert.equal(images.filter((image) => image.includes('fetchpriority="high"')).length, 1);
  assert.ok(images.every((image) => image.includes(' src="/item.webp"')));
});
