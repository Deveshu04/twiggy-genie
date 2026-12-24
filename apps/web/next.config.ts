import { resolve } from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@twiggy/shared"],
  outputFileTracingRoot: resolve(import.meta.dirname, "../.."),
  env: { NEXT_PUBLIC_LIVE_UPDATES: process.env.VERCEL ? "poll" : "stream" },
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.resolve.alias["@libsql/client"] = false;
    }
    return config;
  }
};

export default nextConfig;
