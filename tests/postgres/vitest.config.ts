import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["tests/postgres/documents.integration.ts"] } });
