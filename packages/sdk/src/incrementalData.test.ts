import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import {
  preloadIncrementalData,
  prefetchIncrementalData,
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
