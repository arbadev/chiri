import { expect, test } from "vitest";
import config from "../next.config";

// SEC-2. e2e/security.spec.ts checks that real page and API responses carry them.
test("every path gets three browser protections, and the app does not announce Next.js", async () => {
  expect(config.poweredByHeader).toBe(false);
  expect(await config.headers()).toEqual([{ source: "/:path*", headers: [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "no-referrer" },
  ] }]);
});
