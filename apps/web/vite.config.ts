import vinext from "vinext";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig(({ mode }) => ({
 define: { __REPLY_DEV_LIVE__: JSON.stringify(mode === "live") },
 build: { outDir: "dist" },
 environments: { client: { build: { outDir: "dist/client" } } },
 plugins: [
  vinext({ rscOutDir: "dist/server", ssrOutDir: "dist/server/ssr", clientOutDir: "dist/client" }),
  cloudflare({
   configPath: mode === "deploy" ? "wrangler.production.local.jsonc" : "wrangler.jsonc",
   viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
   inspectorPort: false,
  }),
 ],
}));
