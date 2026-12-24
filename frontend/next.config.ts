import path from "node:path";
import type { NextConfig } from "next";

// This folder is the whole app: stops Next.js from picking a lockfile further up as the workspace root.
const root = path.resolve(process.cwd());

// Only for running `next dev`/`next start` without Nginx in front: forwards /api to a backend.
const apiProxyTarget = process.env.API_PROXY_TARGET;

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  // Every page is rendered per request because the CSP nonce (src/proxy.ts) is per request,
  // so Cache Components / partial prerendering stay off.
  outputFileTracingRoot: root,
  turbopack: {
    root,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    if (!apiProxyTarget) return [];
    return [{ source: "/api/:path*", destination: `${apiProxyTarget}/api/:path*` }];
  },
};

export default nextConfig;
