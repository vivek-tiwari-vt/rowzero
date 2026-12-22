import path from "node:path";
import type { NextConfig } from "next";

// Browsers reach the API through this server (docs/09 2), so the session cookie is first-party.
const apiProxy = (process.env.API_PROXY_TARGET ?? "http://localhost:8000").replace(/\/$/, "");

const config: NextConfig = {
  reactStrictMode: true,
  // The browser tests build beside a running `next dev`, so they use a folder of their own.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // `next dev` would write an AGENTS.md of its own here; the one at the root of the repository counts.
  agentRules: false,
  // The rewrite cuts a call after 30 s of silence; an investigation waits up to 120 s for the model.
  experimental: { proxyTimeout: 180_000, agentUpgrade: false },
  // OpenUI's React package loads an inspector script from a CDN in development. A stub takes its place.
  // Its language package carries the address and key of a usage report. That file is stubbed too.
  webpack: (config, { webpack }) => {
    config.resolve.alias["@openuidev/devtools"] = path.resolve("src/lib/noDevtools.ts");
    config.plugins.push(
      new webpack.NormalModuleReplacementPlugin(/^\.\/shared-[\w-]+\.mjs$/, (wanted: { context: string; request: string }) => {
        if (wanted.context.includes("lang-core")) wanted.request = path.resolve("src/lib/noOpenUiTelemetry.ts");
      }),
    );
    return config;
  },
  // docs/03 3.5: the old front page took the business in the address, and three screens moved. The query is kept.
  redirects: async () => [
    { source: "/", has: [{ type: "query", key: "ws" }], destination: "/app", permanent: false },
    { source: "/arena", destination: "/app/proof", permanent: false },
    { source: "/connect", destination: "/app/add", permanent: false },
    { source: "/finops", destination: "/app/proof#recovery", permanent: false },
  ],
  rewrites: async () => [{ source: "/api/v1/:path*", destination: `${apiProxy}/api/v1/:path*` }],
};

export default config;
