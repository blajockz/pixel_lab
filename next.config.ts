import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  // `next dev` only accepts its live-reload connection from localhost by
  // default. Allow local-network addresses so phones and other computers on
  // the same Wi-Fi (e.g. http://192.168.1.9:3000) can load the app in dev.
  // Development only: has no effect on `next build` / `next start`.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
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
