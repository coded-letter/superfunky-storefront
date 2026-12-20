import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { CommerceDemandContext, useCommerceDemand, useRequestCommerce } from "../state/commerceDemand.ts";
import { useIncrementalData } from "../../../../packages/sdk/src/incrementalData.ts";

test("catalog demand follows mounted consumers and ignores non-commerce shortcodes", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, { document: dom.window.document, window: dom.window, IS_REACT_ACT_ENVIRONMENT: true });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  function Consumer({ requested }: { requested: boolean }) {
    useRequestCommerce(requested);
    return null;
  }
  function Probe({ visible }: { visible: number }) {
    const { consumers, requestCatalog } = useCommerceDemand();
    return React.createElement(
      CommerceDemandContext.Provider,
      { value: requestCatalog },
      React.createElement("span", null, consumers),
      React.createElement(Consumer, { requested: false }),
      ...Array.from({ length: visible }, (_, index) => React.createElement(Consumer, { requested: true, key: index })),
    );
  }
  const root = createRoot(document.querySelector("#root")!);
  for (const [visible, expected] of [[0, "0"], [1, "1"], [2, "2"], [1, "1"], [0, "0"]] as const) {
    await React.act(async () => root.render(React.createElement(Probe, { visible })));
    assert.equal(document.querySelector("span")?.textContent, expected);
  }
  await React.act(async () => root.unmount());
  dom.window.close();
});

test("catalog loading starts only with demand and is shared by visible consumers", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://storefront.test/" });
  Object.assign(globalThis, {
    document: dom.window.document, window: dom.window,
    localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const key = `commerce-data:v7:demand-test-${Date.now()}`;
  let requests = 0;
  function Consumer() {
    useRequestCommerce(true);
    return null;
  }
  function Probe({ visible }: { visible: number }) {
    const { consumers, requestCatalog } = useCommerceDemand();
    useIncrementalData(key, async () => { requests += 1; return "live"; }, consumers > 0, { refreshSeedImmediately: true });
    return React.createElement(
      CommerceDemandContext.Provider,
      { value: requestCatalog },
      ...Array.from({ length: visible }, (_, index) => React.createElement(Consumer, { key: index })),
    );
  }
  const root = createRoot(document.querySelector("#root")!);
  for (const [visible, expected] of [[0, 0], [1, 1], [2, 1], [1, 1], [0, 1], [1, 2]] as const) {
    await React.act(async () => {
      root.render(React.createElement(Probe, { visible }));
      await Promise.resolve();
    });
    assert.equal(requests, expected);
  }
  await React.act(async () => root.unmount());
  dom.window.close();
});
