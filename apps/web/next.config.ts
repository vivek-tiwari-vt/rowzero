import path from "node:path";
import type { NextConfig } from "next";

// Browsers reach the API through this server (docs/09 2), so the session cookie is first-party.
const apiProxy = (process.env.API_PROXY_TARGET ?? "http://localhost:8000").replace(/\/$/, "");

const config: NextConfig = {
  reactStrictMode: true,
  // The rewrite cuts a call after 30 s of silence; an investigation waits up to 120 s for the model.
  experimental: { proxyTimeout: 180_000 },
  // OpenUI's React package loads an inspector script from a CDN in development. A stub takes its place.
  webpack: (webpack) => {
    webpack.resolve.alias["@openuidev/devtools"] = path.resolve("src/lib/noDevtools.ts");
    return webpack;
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
