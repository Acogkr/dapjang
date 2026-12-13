import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    "**/dist/**",
    "**/.next/**",
    "dist-cloudflare/**",
    "**/.vinext/**",
    "**/.wrangler/**",
    ".sites-runtime/**",
    "outputs/**",
    "work/**",
  ]),
  { rules: { "@next/next/no-html-link-for-pages": ["error", "apps/web/app"] } },
]);

export default eslintConfig;
