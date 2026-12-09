import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fetchDevelopmentScripts, injectBuildScripts } from "./build-scripts.mjs";

const config = {
  gtmContainerId: "GTM-TEST123",
  headScripts: '<script>window.headExample = true;</script>',
  bodyScripts: '<script>window.bodyExample = true;</script>',
  footerScripts: '<script>window.footerExample = true;</script>',
};

test("script injection preserves head, body, footer, and GTM placement", () => {
  const html = injectBuildScripts("<html><head></head><body><main></main></body></html>", config);
  assert.match(html, /googletagmanager\.com\/gtm\.js/);
  assert.match(html, /<head>[\s\S]*window\.headExample[\s\S]*<\/head>/);
  assert.match(html, /<body>[\s\S]*googletagmanager\.com\/ns\.html[\s\S]*window\.bodyExample[\s\S]*<main>/);
  assert.match(html, /<\/main>[\s\S]*window\.footerExample[\s\S]*<\/body>/);
  assert.doesNotMatch(injectBuildScripts("<head></head><body></body>", { gtmContainerId: "invalid" }), /googletagmanager/);
});

test("backend discovery reports HTTP, GraphQL, and malformed configuration errors", async () => {
  await assert.rejects(fetchDevelopmentScripts("https://example.test/graphql", "", async () => new Response("", { status: 503 })), /HTTP 503/);
  await assert.rejects(fetchDevelopmentScripts("https://example.test/graphql", "", async () => Response.json({ errors: [{ message: "unavailable" }] })), /unavailable/);
  await assert.rejects(fetchDevelopmentScripts("https://example.test/graphql", "", async () => Response.json({ data: { funkycommerceStaticGenerationConfig: "[]" } })), /must be an object/);
});

test("Vite development HTML includes current backend scripts on each request", async () => {
  let headScripts = config.headScripts;
  const requireFromApp = createRequire(new URL("../package.json", import.meta.url));
  const viteCli = join(dirname(requireFromApp.resolve("vite/package.json")), "bin", "vite.js");
  const backend = createHttpServer((_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ data: { funkycommerceStaticGenerationConfig: JSON.stringify({ ...config, headScripts }) } }));
  });
  await new Promise((resolve) => backend.listen(0, "127.0.0.1", resolve));
  const appRoot = new URL("..", import.meta.url).pathname;
  const vite = spawn(process.execPath, [viteCli, "--host", "127.0.0.1", "--port", "0"], {
    cwd: appRoot,
    env: { ...process.env, VITE_GRAPHQL_ENDPOINT: `http://127.0.0.1:${backend.address().port}/graphql` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const url = await new Promise((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => reject(new Error(`Vite did not start: ${output}`)), 15000);
      vite.stdout.on("data", (chunk) => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
        if (match) {
          clearTimeout(timer);
          resolve(match[0]);
        }
      });
      vite.stderr.on("data", (chunk) => { output += chunk; });
      vite.once("error", reject);
      vite.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Vite exited with ${code}: ${output}`));
      });
    });
    const first = await (await fetch(url)).text();
    assert.match(first, /<head>[\s\S]*window\.headExample[\s\S]*<\/head>/);
    assert.match(first, /window\.bodyExample/);
    assert.match(first, /window\.footerExample/);
    headScripts = "<script>window.updatedExample = true;</script>";
    const second = await (await fetch(url)).text();
    assert.match(second, /window\.updatedExample/);
    assert.doesNotMatch(second, /window\.headExample/);
  } finally {
    if (vite.exitCode === null && vite.signalCode === null) {
      vite.kill("SIGTERM");
      await new Promise((resolve) => vite.once("exit", resolve));
    }
    await new Promise((resolve, reject) => backend.close((error) => error ? reject(error) : resolve()));
  }
});
