import type { NextConfig } from "next";

// Set at build time together with NEXT_PUBLIC_API_BASE_URL=/api/v1 to serve the API from the web origin (one public link).
const apiProxy = process.env.API_PROXY_TARGET?.replace(/\/$/, "");

const config: NextConfig = {
  reactStrictMode: true,
  rewrites: async () => (apiProxy ? [{ source: "/api/v1/:path*", destination: `${apiProxy}/api/v1/:path*` }] : []),
};

export default config;
