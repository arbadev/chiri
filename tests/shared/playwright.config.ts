import { defineConfig } from "@playwright/test";

// Opt in to a disposable shared server: the proof creates documents and never touches the local demo by default.
if (!process.env.SHARED_BASE_URL) throw new Error("e2e:shared requires SHARED_BASE_URL for a disposable Compose stack");
export default defineConfig({ testDir: ".", testMatch: process.env.SHARED_RESTART_PROJECT ? "restart.proof.ts" : "documents.browser.ts", workers: 1,
  use: { browserName: "chromium", baseURL: process.env.SHARED_BASE_URL } });
