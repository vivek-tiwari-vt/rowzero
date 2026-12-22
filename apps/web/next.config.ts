import path from "node:path";
import type { NextConfig } from "next";

// Set at build time together with NEXT_PUBLIC_API_BASE_URL=/api/v1 to serve the API from the web origin (one public link).
const apiProxy = process.env.API_PROXY_TARGET?.replace(/\/$/, "");

const config: NextConfig = {
  reactStrictMode: true,
  // OpenUI's React package loads an inspector script from a CDN in development. A stub takes its place.
  webpack: (webpack) => {
    webpack.resolve.alias["@openuidev/devtools"] = path.resolve("src/lib/noDevtools.ts");
    return webpack;
  },
  rewrites: async () => (apiProxy ? [{ source: "/api/v1/:path*", destination: `${apiProxy}/api/v1/:path*` }] : []),
};

export default config;
