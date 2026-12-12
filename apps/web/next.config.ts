import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The browser only talks to Next; /api/* is proxied to Express so the session cookie stays first-party.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${process.env.API_URL ?? "http://localhost:4000"}/api/:path*` }];
  },
  experimental: {
    proxyClientMaxBodySize: "16mb", // uploads up to 15 MB
    proxyTimeout: 120_000, // chat answers can take a while
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
