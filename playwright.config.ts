import { defineConfig } from "@playwright/test";

// Workers reload this config in different processes; inherit the runner's port.
const port = Number(process.env.E2E_PORT ?? 20000 + process.pid % 30000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("E2E_PORT must be an integer between 1 and 65535");
}
process.env.E2E_PORT = String(port);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  use: { browserName: "chromium", baseURL },
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    env: { SUGGESTION_PROVIDER: "fake" },
    reuseExistingServer: false,
  },
});
