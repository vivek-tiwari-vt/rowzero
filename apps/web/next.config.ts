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
  rewrites: async () => [{ source: "/api/v1/:path*", destination: `${apiProxy}/api/v1/:path*` }],
};

export default config;
