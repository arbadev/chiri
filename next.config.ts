import type { NextConfig } from "next";

export default {
  agentRules: false,
  devIndicators: false,
  serverExternalPackages: ["yjs"],
  allowedDevOrigins: ["127.0.0.1"],
  outputFileTracingExcludes: { "/**": ["./ai-sessions/**"] },
  // Keep the ordinary build compatible with `npm start`.
  ...(process.env.CHIRI_DOCKER_BUILD === "1" && { output: "standalone" as const }),
} satisfies NextConfig;
