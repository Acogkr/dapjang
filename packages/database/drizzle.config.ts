import { defineConfig } from "drizzle-kit";
export default defineConfig({
 out: "./packages/database/migrations",
 schema: "./packages/database/src/schema.ts",
 dialect: "sqlite",
});
