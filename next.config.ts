import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // No "X-Powered-By: Next.js" header (less fingerprinting).
  poweredByHeader: false,
  // Never ship source maps: the browser only gets minified bundles, and the
  // server code, secrets and database access never leave the server.
  productionBrowserSourceMaps: false,
  // Build assets skip proxy.ts (which sets the other security headers).
  redirects() {
    return [
      { source: "/organiser", destination: "/organizer", permanent: false },
    ];
  },
  headers() {
    return [
      {
        source: "/_next/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
        ],
      },
    ];
  },
  experimental: {
    agentFeedback: true,
    // Integrity hashes on our script tags (works with the static CSP set in
    // proxy.ts; nonces would rule out Partial Prerendering).
    sri: { algorithm: "sha256" },
    // Match proxy.ts MAX_API_BODY (30 MB) so large backup restores are not
    // silently truncated at Next.js 16's 10 MB default proxy buffer limit.
    proxyClientMaxBodySize: "30mb",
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
