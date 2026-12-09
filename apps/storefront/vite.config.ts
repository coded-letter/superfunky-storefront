import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { fetchDevelopmentScripts, injectBuildScripts } from "./scripts/build-scripts.mjs";

const frontendRoot = fileURLToPath(new URL("../..", import.meta.url));

// `@funky/ui` is a real pnpm workspace package now (see ../../pnpm-workspace.yaml),
// symlinked into node_modules with its peerDependencies (react, react-router-dom,
// lucide-react, react-helmet-async) resolved against this app's copies — no manual
// aliasing needed for it to share a single instance of those libraries.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const endpoint = (process.env.VITE_GRAPHQL_ENDPOINT || env.VITE_GRAPHQL_ENDPOINT || "https://dev.superfunky.pro/graphql").trim();
  const siteUrl = process.env.VITE_SITE_URL || env.VITE_SITE_URL || "";
  return {
    define: {
      "import.meta.env.STOREFRONT_EXPECTED_LOCALES": JSON.stringify(
        process.env.STOREFRONT_EXPECTED_LOCALES || "",
      ),
    },
    plugins: [
      react(),
      {
        name: "storefront-development-scripts",
        apply: "serve",
        async transformIndexHtml(html, context) {
          try {
            const config = await fetchDevelopmentScripts(endpoint, siteUrl);
            return injectBuildScripts(html, config);
          } catch (error) {
            context.server?.config.logger.warn(
              `[storefront-development-scripts] Could not load backend scripts: ${error instanceof Error ? error.message : String(error)}`,
            );
            return html;
          }
        },
      },
    ],
    build: {
      manifest: true,
      sourcemap: true,
    },
    server: {
      host: "127.0.0.1",
      port: 4173,
      fs: {
        allow: [frontendRoot],
      },
    },
  };
});
