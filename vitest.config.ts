import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "server-only": "next/dist/compiled/server-only/empty.js" } },
  test: { exclude: [...configDefaults.exclude, "e2e/**", ".next/**", "ai-sessions/**"] },
});
