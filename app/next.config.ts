import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Walrus encodes blobs with a WebAssembly module loaded from disk; keep it out of the bundle.
  serverExternalPackages: ["@mysten/walrus", "@mysten/walrus-wasm"],
  experimental: {
    // YetiSplit is a browser-only wallet app: pages wait for wallet and chain
    // data by design, so only validate segments that opt in with `instant`.
    instantInsights: { validationLevel: "manual-warning" },
  },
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
