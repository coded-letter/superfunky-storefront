import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import {
  invalidateIncrementalDataPrefix,
  preloadIncrementalData,
  prefetchIncrementalData,
  refreshIncrementalData,
  seedIncrementalData,
  seedStorefrontHydration,
  useIncrementalData,
} from "./incrementalData.ts";

test("route-specific static hydration accepts every public content cache family", async () => {
  const suffix = Date.now();
  const keys = [
    `storefront-route-registry:v11:pl:pl,en:${suffix}`,
    `blog-data:v5:en:EN:${suffix}`,
    `community:v12:en:EN:0:0:${suffix}`,
    `community:feed:v2:en:EN:public:0:${suffix}`,
    `author:v3:author-${suffix}:en:EN:en`,
    `commerce-data:v6:en:EN:${suffix}`,
    `commerce-data:v7:en:EN:${suffix}`,
    `product:/product/example-${suffix}/`,
    `product:example-${suffix}`,
    `post:/example-${suffix}/`,
    `product-category:v2:URI:/pro-category/example-${suffix}/:en`,
    `product-tag:v2:URI:/pro-tag/example-${suffix}/:en`,
    `product-brand:v2:URI:/brand/example-${suffix}/:en`,
    `product-category:v3:URI:/category/example-${suffix}/:en`,
    `product-tag:v3:URI:/tag/example-${suffix}/:en`,
    `product-brand:v3:URI:/brand/example-${suffix}/:en`,
    `post-category-archive:URI:/category/example-${suffix}/:en`,
    `post-tag-archive:URI:/tag/example-${suffix}/:en`,
    `author:v2:author-${suffix}:en:EN:en`,
  ];
  const value = { seeded: true };

  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "static-route-test",
    contentRevision: 0,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: keys.map((cacheKey) => ({ cacheKey, value, dependencies: ["route:/"] })),
  }));

  for (const key of keys) {
    assert.deepEqual(
      await prefetchIncrementalData(key, async () => {
        throw new Error(`Unexpected fetch for ${key}`);
      }),
      value,
    );
  }
});

test("private responses are never persisted in the incremental cache", async () => {
  const dom = new JSDOM("", { url: "https://storefront.test/" });
  Object.assign(globalThis, { localStorage: dom.window.localStorage, window: dom.window });
  const key = `private-test:${Date.now()}`;

  await preloadIncrementalData(key, async () => ({ cachePrivate: true, secret: "protected" }));

  assert.equal(dom.window.localStorage.getItem(`funkycommerce-isg-cache:${key}`), null);
  dom.window.close();
});

test("live responses clear seed freshness metadata before subsequent renders", async () => {
  const dom = new JSDOM("", { url: "https://storefront.test/" });
  Object.assign(globalThis, { document: dom.window.document, window: dom.window });
  const key = `page:/live-metadata-${Date.now()}/`;
  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 0,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "seed", dependencies: ["route:/"] }],
  }));
  assert.notEqual(dom.window.localStorage.getItem(`funkycommerce-isg-meta:${key}`), null);
  await preloadIncrementalData(key, async () => "live");
  assert.equal(dom.window.localStorage.getItem(`funkycommerce-isg-meta:${key}`), null);

  const React = await import("react");
  const { renderToString } = await import("react-dom/server");
  function Probe() {
    const state = useIncrementalData(key, async () => "newer");
    return React.createElement("span", null, state.isRevalidating ? "revalidating" : "trusted");
  }
  assert.match(renderToString(React.createElement(Probe)), /revalidating/);
  dom.window.close();
});

test("invalidating an in-flight request prevents it from repopulating or deleting newer work", async () => {
  const dom = new JSDOM("", { url: "https://storefront.test/" });
  Object.assign(globalThis, { document: dom.window.document, window: dom.window });
  const key = `invalidation-test:${Date.now()}`;
  let resolveOld!: (value: string) => void;
  let resolveNew!: (value: string) => void;
  const old = preloadIncrementalData(key, () => new Promise<string>((resolve) => { resolveOld = resolve; }));
  invalidateIncrementalDataPrefix(key);
  const fresh = preloadIncrementalData(key, () => new Promise<string>((resolve) => { resolveNew = resolve; }));
  resolveOld("old");
  assert.equal(await old, "old");
  const deduplicated = preloadIncrementalData(key, async () => "unexpected");
  assert.equal(deduplicated, fresh);
  resolveNew("new");
  assert.equal(await fresh, "new");
  assert.equal(await prefetchIncrementalData(key, async () => "unexpected"), "new");
  assert.equal(JSON.parse(dom.window.localStorage.getItem(`funkycommerce-isg-cache:${key}`)!), "new");
  dom.window.close();
});

test("a prerendered hydration seed is immediately revalidated with fresh content", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `hydration-test:${Date.now()}`;
  let resolveFresh!: (value: string) => void;
  let fetchCount = 0;
  const freshResponse = new Promise<string>((resolve) => {
    resolveFresh = resolve;
  });

  seedIncrementalData(key, "prerendered-old");

  function Probe() {
    const { data } = useIncrementalData(key, () => {
      fetchCount += 1;
      return freshResponse;
    });
    return React.createElement("span", null, data);
  }

  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(Probe));
  });

  assert.equal(document.querySelector("span")?.textContent, "prerendered-old");
  assert.equal(fetchCount, 1);

  await React.act(async () => {
    resolveFresh("network-fresh");
    await freshResponse;
  });

  assert.equal(document.querySelector("span")?.textContent, "network-fresh");
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("a revisionless static hydration seed remains trusted until its bounded expiry", async () => {
  const dom = new JSDOM('<html data-storefront-ready="true"><body><div id="root"></div></body></html>', {
    url: "https://storefront.test/",
  });
  Object.assign(globalThis, {
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  dom.window.requestIdleCallback = (callback: IdleRequestCallback) => {
    callback({ didTimeout: false, timeRemaining: () => 50 });
    return 1;
  };

  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `page:/revisionless-hydration-test-${Date.now()}/`;
  let fetchCount = 0;

  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 0,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "build-old", dependencies: ["page:67"] }],
  }));

  function Probe() {
    const { data } = useIncrementalData(key, async () => {
      fetchCount += 1;
      return "editor-fresh";
    });
    return React.createElement("span", null, data);
  }

  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(Probe));
    await Promise.resolve();
  });

  assert.equal(fetchCount, 0);
  assert.equal(document.querySelector("span")?.textContent, "build-old");
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("live data can refresh immediately even when its static seed is unexpired", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `commerce-data:v7:live-test-${Date.now()}`;
  let fetchCount = 0;
  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 0,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "seed", dependencies: ["product:1"] }],
  }));
  function Probe() {
    const { data } = useIncrementalData(key, async () => {
      fetchCount += 1;
      return "live";
    }, true, { refreshSeedImmediately: true });
    return React.createElement("span", null, data);
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(Probe));
    await Promise.resolve();
  });
  assert.equal(fetchCount, 1);
  assert.equal(document.querySelector("span")?.textContent, "live");
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("lightweight refresh unlocks cached data before a deferred full refresh", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `product:/fast-refresh-${Date.now()}/`;
  seedStorefrontHydration({
    schemaVersion: 1, shellVersion: "shell-test", contentRevision: 0,
    generatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "saved", dependencies: ["product:1"] }],
  });
  let fullCount = 0;
  let completeFull: (value: string) => void = () => {};
  function Probe() {
    const state = useIncrementalData(key, () => {
      fullCount += 1;
      return new Promise<string>((resolve) => { completeFull = resolve; });
    }, true, {
      refreshSeedImmediately: true,
      refreshCached: async (cached) => `${cached}-verified`,
      backgroundRefreshDelayMs: 20,
    });
    return React.createElement("span", null, `${state.data}:${state.isRevalidating}`);
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(Probe));
    await Promise.resolve();
  });
  assert.equal(document.querySelector("span")?.textContent, "saved-verified:false");
  assert.equal(fullCount, 0);
  await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
  assert.equal(fullCount, 1);
  assert.equal(document.querySelector("span")?.textContent, "saved-verified:false");
  await React.act(async () => { completeFull("complete"); await Promise.resolve(); });
  assert.equal(document.querySelector("span")?.textContent, "complete:false");
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("unsupported lightweight refresh uses the full loader without scheduling a duplicate", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `product:/fast-fallback-${Date.now()}/`;
  seedStorefrontHydration({
    schemaVersion: 1, shellVersion: "shell-test", contentRevision: 0,
    generatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "saved", dependencies: ["product:1"] }],
  });
  let fullCount = 0;
  function Probe() {
    const state = useIncrementalData(key, async () => { fullCount += 1; return "full"; }, true, {
      refreshSeedImmediately: true,
      refreshCached: async () => null,
      backgroundRefreshDelayMs: 5,
    });
    return React.createElement("span", null, state.data);
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => { root.render(React.createElement(Probe)); await Promise.resolve(); });
  await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  assert.equal(document.querySelector("span")?.textContent, "full");
  assert.equal(fullCount, 1);
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("prefetch and multiple mounted consumers share verification and deferred content refresh", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `product:/shared-fast-${Date.now()}/`;
  seedIncrementalData(key, "seed");
  let verifyCount = 0;
  let fullCount = 0;
  let resolveFast!: (value: string) => void;
  const verify = () => {
    verifyCount += 1;
    return new Promise<string>((resolve) => { resolveFast = resolve; });
  };
  const full = async () => { fullCount += 1; return "full"; };
  const prefetched = refreshIncrementalData(key, full, verify, 30);
  function Probe({ name }: { name: string }) {
    const state = useIncrementalData(key, full, true, {
      refreshSeedImmediately: true, refreshCached: verify, backgroundRefreshDelayMs: 30,
    });
    return React.createElement("span", { "data-name": name }, `${state.data}:${state.isRevalidating}`);
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(React.Fragment, null, React.createElement(Probe, { name: "a" }), React.createElement(Probe, { name: "b" })));
    await Promise.resolve();
  });
  await React.act(async () => { resolveFast("verified"); await prefetched; });
  assert.equal(verifyCount, 1);
  assert.deepEqual([...document.querySelectorAll("span")].map((node) => node.textContent), ["verified:false", "verified:false"]);
  await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
  assert.equal(fullCount, 1);
  assert.deepEqual([...document.querySelectorAll("span")].map((node) => node.textContent), ["full:false", "full:false"]);
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("recent prefetch avoids duplicate verification and does not fetch full content after navigation away", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `product:/unmount-fast-${Date.now()}/`;
  seedIncrementalData(key, "seed");
  let verifyCount = 0;
  let fullCount = 0;
  const verify = async () => { verifyCount += 1; return "verified"; };
  const full = async () => { fullCount += 1; return "full"; };
  await refreshIncrementalData(key, full, verify, 40);
  function Probe() {
    const state = useIncrementalData(key, full, true, {
      refreshSeedImmediately: true, refreshCached: verify, backgroundRefreshDelayMs: 40,
    });
    return React.createElement("span", null, state.data);
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => { root.render(React.createElement(Probe)); await Promise.resolve(); });
  assert.equal(verifyCount, 1);
  await React.act(async () => root.unmount());
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(fullCount, 0);
  assert.equal(await prefetchIncrementalData(key, async () => "unexpected"), "verified");
  dom.window.close();
});

test("commerce verification is reused during the configured interval and refreshed after it", async () => {
  const key = `product:/interval-${Date.now()}/`;
  seedIncrementalData(key, "saved");
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  let calls = 0;
  const verify = async () => `verified-${++calls}`;
  try {
    assert.equal(await refreshIncrementalData(key, async () => "full", verify, 60_000, 300_000), "verified-1");
    now += 299_999;
    seedStorefrontHydration({
      schemaVersion: 1, shellVersion: "shell-test", contentRevision: 0,
      generatedAt: new Date(now).toISOString(), expiresAt: new Date(now + 60_000).toISOString(),
      entries: [{ cacheKey: key, value: "older-build-seed", dependencies: ["product:1"] }],
    });
    assert.equal(await refreshIncrementalData(key, async () => "full", verify, 60_000, 300_000), "verified-1");
    assert.equal(calls, 1);
    now += 1;
    assert.equal(await refreshIncrementalData(key, async () => "full", verify, 60_000, 300_000), "verified-2");
    assert.equal(calls, 2);
  } finally {
    Date.now = realNow;
    invalidateIncrementalDataPrefix(key);
  }
});

test("active commerce views refresh in the background without setting a loading state", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `product:/active-interval-${Date.now()}/`;
  seedIncrementalData(key, "saved");
  let calls = 0;
  let complete!: (value: string) => void;
  const verify = async () => ++calls === 1 ? "verified" : new Promise<string>((resolve) => { complete = resolve; });
  function Probe() {
    const state = useIncrementalData(key, async () => "full", true, {
      refreshSeedImmediately: true, refreshCached: verify, refreshIntervalMs: 30, backgroundRefreshDelayMs: 60_000,
    });
    return React.createElement("span", null, `${state.data}:${state.isRevalidating}`);
  }
  const root = createRoot(document.querySelector("#root")!);
  try {
    await React.act(async () => { root.render(React.createElement(Probe)); await Promise.resolve(); });
    assert.equal(document.querySelector("span")?.textContent, "verified:false");
    await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    assert.equal(calls, 2);
    assert.equal(document.querySelector("span")?.textContent, "verified:false");
    await React.act(async () => { complete("updated"); await Promise.resolve(); });
    assert.equal(document.querySelector("span")?.textContent, "updated:false");
  } finally {
    await React.act(async () => root.unmount());
    invalidateIncrementalDataPrefix(key);
    dom.window.close();
  }
});

test("invalidating a pending lightweight refresh prevents its deferred full request", async () => {
  const key = `product:/invalid-fast-${Date.now()}/`;
  seedIncrementalData(key, "seed");
  let resolveFast!: (value: string) => void;
  let fullCount = 0;
  const request = refreshIncrementalData(key, async () => { fullCount += 1; return "full"; },
    () => new Promise<string>((resolve) => { resolveFast = resolve; }), 5);
  invalidateIncrementalDataPrefix(key);
  resolveFast("verified");
  await request;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fullCount, 0);
});

test("replacing a seed with an equal value still supersedes its pending verification", async () => {
  const key = `product:/equal-reseed-${Date.now()}/`;
  seedIncrementalData(key, "same");
  let resolveFast!: (value: string) => void;
  const request = refreshIncrementalData(key, async () => "old-full",
    () => new Promise<string>((resolve) => { resolveFast = resolve; }), 5);
  seedIncrementalData(key, "same");
  resolveFast("same");
  await request;
  let calls = 0;
  await refreshIncrementalData(key, async () => "new-full", async () => { calls += 1; return "new-verified"; }, 5);
  assert.equal(calls, 1);
  invalidateIncrementalDataPrefix(key);
});

test("reseeding supersedes an already-running deferred full refresh", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `product:/reseed-fast-${Date.now()}/`;
  seedIncrementalData(key, "seed");
  let resolveFull!: (value: string) => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  function Probe() {
    const state = useIncrementalData(key, () => {
      markStarted();
      return new Promise<string>((done) => { resolveFull = done; });
    }, true, { refreshSeedImmediately: true, refreshCached: async () => "verified", backgroundRefreshDelayMs: 1 });
    return React.createElement("span", null, state.data);
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => { root.render(React.createElement(Probe)); await Promise.resolve(); });
  await started;
  seedIncrementalData(key, "replacement");
  await React.act(async () => { resolveFull("old-full"); await new Promise((resolve) => setTimeout(resolve, 10)); });
  assert.equal(await prefetchIncrementalData(key, async () => "unexpected"), "replacement");
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("immediate refresh marks cached data as revalidating on the first render", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { renderToString } = await import("react-dom/server");
  const key = `product:/first-render-${Date.now()}/`;
  assert.ok(seedStorefrontHydration({
    schemaVersion: 1, shellVersion: "shell-test", contentRevision: 0,
    generatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "stale-price", dependencies: ["product:1"] }],
  }));
  function Probe() {
    const state = useIncrementalData(key, async () => "live-price", true, { refreshSeedImmediately: true });
    return React.createElement("span", null, state.isRevalidating ? "pending" : state.data);
  }
  assert.match(renderToString(React.createElement(Probe)), /pending/);
  dom.window.close();
});

test("immediate product refresh settles to live data or reports failure without clearing cache", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.querySelector("#root")!);
  const prefix = `product:/live-test-${Date.now()}`;
  let resolveLive: (value: string) => void = () => { throw new Error("Missing live request"); };
  let rejectLive: (reason: Error) => void = () => { throw new Error("Missing live request"); };
  let requests = 0;
  const fetchLive = () => {
    requests += 1;
    return new Promise<string>((resolve, reject) => { resolveLive = resolve; rejectLive = reject; });
  };
  function Probe({ suffix }: { suffix: string }) {
    const state = useIncrementalData(`${prefix}-${suffix}/`, fetchLive, true, { refreshSeedImmediately: true });
    return React.createElement("span", null,
      state.isLoading || state.isRevalidating ? "pending" : state.error ? `error:${state.error.message}` : state.data);
  }
  const seed = (suffix: string) => seedStorefrontHydration({
    schemaVersion: 1, shellVersion: "shell-test", contentRevision: 0,
    generatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: `${prefix}-${suffix}/`, value: "cached-price", dependencies: ["product:1"] }],
  });
  assert.ok(seed("one"));
  assert.ok(seed("two"));
  await React.act(async () => { root.render(React.createElement(Probe, { suffix: "one" })); });
  assert.equal(document.querySelector("span")?.textContent, "pending");
  await React.act(async () => { resolveLive("current-price"); await Promise.resolve(); });
  assert.equal(document.querySelector("span")?.textContent, "current-price");
  await React.act(async () => { root.render(React.createElement(Probe, { suffix: "two" })); });
  assert.equal(document.querySelector("span")?.textContent, "pending");
  await React.act(async () => { rejectLive(new Error("offline")); await Promise.resolve(); });
  assert.equal(document.querySelector("span")?.textContent, "error:offline");
  assert.equal(requests, 2);
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("live refresh errors remain visible when cached data exists", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `commerce-data:v7:error-test-${Date.now()}`;
  seedIncrementalData(key, "cached");
  function Probe() {
    const { error } = useIncrementalData(key, async () => {
      throw new Error("Live catalog unavailable");
    }, true, { refreshSeedImmediately: true });
    return React.createElement("span", null, error?.message || "");
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(Probe));
    await Promise.resolve();
  });
  assert.equal(document.querySelector("span")?.textContent, "Live catalog unavailable");
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("an expired revisionless static seed renders immediately and refreshes after readiness", async () => {
  const dom = new JSDOM('<html data-storefront-ready="true"><body><div id="root"></div></body></html>', {
    url: "https://storefront.test/",
  });
  Object.assign(globalThis, {
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  dom.window.requestIdleCallback = (callback: IdleRequestCallback) => {
    callback({ didTimeout: false, timeRemaining: () => 50 });
    return 1;
  };
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `post:/expired-static-${Date.now()}/`;
  let resolveFresh!: (value: string) => void;
  let fetchCount = 0;
  const freshResponse = new Promise<string>((resolve) => { resolveFresh = resolve; });
  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 0,
    generatedAt: new Date(Date.now() - 120_000).toISOString(),
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "build-old", dependencies: ["route:/post"] }],
  }));
  function Probe() {
    const { data } = useIncrementalData(key, () => {
      fetchCount += 1;
      return freshResponse;
    });
    return React.createElement("span", null, data);
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(Probe));
    await Promise.resolve();
  });
  assert.equal(document.querySelector("span")?.textContent, "build-old");
  assert.equal(fetchCount, 1);
  await React.act(async () => {
    resolveFresh("editor-fresh");
    await freshResponse;
  });
  assert.equal(document.querySelector("span")?.textContent, "editor-fresh");
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("a failed artifact revision check falls back to live data", async () => {
  const dom = new JSDOM(
    '<html data-storefront-ready="true"><head><meta name="storefront-artifact-revision-endpoint" content="https://cms.test/revision"></head><body><div id="root"></div></body></html>',
    { url: "https://storefront.test/" },
  );
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const warnings: unknown[][] = [];
  Object.assign(globalThis, {
    document: dom.window.document,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async () => new Response(null, { status: 503 }),
  });
  console.warn = (...args) => { warnings.push(args); };
  dom.window.requestIdleCallback = (callback: IdleRequestCallback) => {
    callback({ didTimeout: false, timeRemaining: () => 50 });
    return 1;
  };
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `page:/revision-failure-${Date.now()}/`;
  let fetchCount = 0;
  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 7,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "seed", dependencies: ["route:/"] }],
  }));
  function Probe() {
    const { data } = useIncrementalData(key, async () => {
      fetchCount += 1;
      return "live";
    });
    return React.createElement("span", null, data);
  }
  const root = createRoot(document.querySelector("#root")!);
  try {
    await React.act(async () => {
      root.render(React.createElement(Probe));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    assert.equal(fetchCount, 1);
    assert.equal(document.querySelector("span")?.textContent, "live");
    assert.match(String(warnings[0]?.[0]), /revision check failed/i);
  } finally {
    await React.act(async () => root.unmount());
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    dom.window.close();
  }
});

test("an unmounted seeded route does not start a deferred refresh", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `page:/unmounted-${Date.now()}/`;
  let fetchCount = 0;
  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 0,
    generatedAt: new Date(Date.now() - 120_000).toISOString(),
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "seed", dependencies: ["route:/"] }],
  }));
  function Probe() {
    useIncrementalData(key, async () => {
      fetchCount += 1;
      return "live";
    });
    return React.createElement("span", null, "seed");
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => root.render(React.createElement(Probe)));
  await React.act(async () => root.unmount());
  dom.window.dispatchEvent(new dom.window.Event("funky:storefront-ready"));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(fetchCount, 0);
  dom.window.close();
});

test("a deferred seed check cannot restore data after another caller refreshes it", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  dom.window.requestIdleCallback = (callback: IdleRequestCallback) => {
    callback({ didTimeout: false, timeRemaining: () => 50 });
    return 1;
  };
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `page:/concurrent-refresh-${Date.now()}/`;
  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 0,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "seed", dependencies: ["route:/"] }],
  }));
  let fetchCount = 0;
  function Probe() {
    const { data } = useIncrementalData(key, async () => {
      fetchCount += 1;
      return "newer-live";
    });
    return React.createElement("span", null, data);
  }
  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => root.render(React.createElement(Probe)));
  await preloadIncrementalData(key, async () => "live");
  await React.act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("funky:storefront-ready"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(fetchCount, 1);
  assert.equal(document.querySelector("span")?.textContent, "newer-live");
  assert.equal(dom.window.localStorage.getItem(`funkycommerce-isg-meta:${key}`), null);
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("invalid persisted expiry is never trusted as a current seed", async () => {
  const dom = new JSDOM("", { url: "https://storefront.test/" });
  Object.assign(globalThis, { document: dom.window.document, window: dom.window });
  const key = `page:/invalid-expiry-${Date.now()}/`;
  dom.window.localStorage.setItem(`funkycommerce-isg-cache:${key}`, JSON.stringify("cached"));
  dom.window.localStorage.setItem(`funkycommerce-isg-meta:${key}`, JSON.stringify({
    contentRevision: 0,
    expiresAt: "invalid",
    dependencies: ["route:/"],
  }));
  const React = await import("react");
  const { renderToString } = await import("react-dom/server");
  function Probe() {
    const state = useIncrementalData(key, async () => "live");
    return React.createElement("span", null, state.isRevalidating ? "revalidating" : "trusted");
  }
  assert.match(renderToString(React.createElement(Probe)), /revalidating/);
  dom.window.close();
});

test("a current trusted artifact seed avoids duplicate first-render data requests", async () => {
  const dom = new JSDOM(
    '<head><meta name="storefront-artifact-revision-endpoint" content="https://cms.test/wp-json/funkycommerce-artifacts/v1/revision"></head><body><div id="root"></div></body>',
    { url: "https://storefront.test/" },
  );
  Object.assign(globalThis, {
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async () => new Response(JSON.stringify({
      schemaVersion: 1,
      siteKey: "storefront-test",
      revision: 7,
      changedAt: new Date().toISOString(),
      dependencies: ["route:/"],
      etag: '"revision-7"',
    }), { status: 200, headers: { "Content-Type": "application/json" } }),
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `artifact-route:v1:/test-${Date.now()}`;
  let fetchCount = 0;

  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 7,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{
      cacheKey: key,
      value: "artifact-current",
      dependencies: ["route:/"],
    }],
  }));

  function Probe() {
    const { data } = useIncrementalData(key, async () => {
      fetchCount += 1;
      return "network";
    });
    return React.createElement("span", null, data);
  }

  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(Probe));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  assert.equal(document.querySelector("span")?.textContent, "artifact-current");
  assert.equal(fetchCount, 0);
  dom.window.dispatchEvent(new dom.window.Event("funky:storefront-ready"));
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(fetchCount, 0);
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("an outdated artifact seed defers live refresh until the storefront is ready", async () => {
  const dom = new JSDOM(
    '<head><meta name="storefront-artifact-revision-endpoint" content="https://cms.test/revision"></head><body><div id="root"></div></body>',
    { url: "https://storefront.test/" },
  );
  let revisionChecks = 0;
  Object.assign(globalThis, {
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async () => {
      revisionChecks += 1;
      return new Response(JSON.stringify({
        schemaVersion: 1,
        siteKey: "storefront-test",
        revision: 9,
        changedAt: new Date().toISOString(),
        dependencies: ["route:/"],
        etag: '"revision-9"',
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `artifact-route:v1:/outdated-${Date.now()}`;
  let dataFetches = 0;

  assert.ok(seedStorefrontHydration({
    schemaVersion: 1,
    shellVersion: "shell-test",
    contentRevision: 6,
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    entries: [{ cacheKey: key, value: "artifact-old", dependencies: ["route:/"] }],
  }));

  function Probe() {
    const { data } = useIncrementalData(key, async () => {
      dataFetches += 1;
      return "network-fresh";
    });
    return React.createElement("span", null, data);
  }

  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => root.render(React.createElement(Probe)));
  assert.equal(document.querySelector("span")?.textContent, "artifact-old");
  assert.equal(revisionChecks, 0);
  assert.equal(dataFetches, 0);

  dom.window.dispatchEvent(new dom.window.Event("funky:storefront-ready"));
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  assert.equal(revisionChecks, 0, "the recent revision response is deduplicated");
  assert.equal(dataFetches, 1);
  assert.equal(document.querySelector("span")?.textContent, "network-fresh");
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("disabled incremental data waits to fetch until route-critical content is ready", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `deferred-test:${Date.now()}`;
  let fetchCount = 0;

  function Probe({ enabled }: { enabled: boolean }) {
    const { data, isLoading } = useIncrementalData(
      key,
      async () => {
        fetchCount += 1;
        return "loaded";
      },
      enabled,
    );
    return React.createElement("span", null, `${isLoading}:${data || ""}`);
  }

  const root = createRoot(document.querySelector("#root")!);
  await React.act(async () => {
    root.render(React.createElement(Probe, { enabled: false }));
  });
  assert.equal(fetchCount, 0);
  assert.equal(document.querySelector("span")?.textContent, "false:");

  await React.act(async () => {
    root.render(React.createElement(Probe, { enabled: true }));
  });
  assert.equal(fetchCount, 1);
  assert.equal(document.querySelector("span")?.textContent, "false:loaded");

  await React.act(async () => root.unmount());
  dom.window.close();
});
