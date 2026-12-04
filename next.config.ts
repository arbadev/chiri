import type { NextConfig } from "next";

export default {
  agentRules: false,
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: ["yjs"],
  allowedDevOrigins: ["127.0.0.1"],
  outputFileTracingExcludes: { "/**": ["./ai-sessions/**"] },
  // No site may frame the editor, no response is type-sniffed, and no request names the page it came from.
  headers: () => [{ source: "/:path*", headers: [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "no-referrer" },
  ] }],
  // Keep the ordinary build compatible with `npm start`.
  ...(process.env.CHIRI_DOCKER_BUILD === "1" && { output: "standalone" as const }),
} satisfies NextConfig;
