import type { NextConfig } from "next";
import {
  DISCORD_ACTIVITY_HEADERS,
  SECURITY_HEADERS,
  UPLOAD_PAGE_HEADERS,
} from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // The Docker image (Dockerfile) builds a self-contained server that needs no pnpm
  // install where it runs. Vercel and `pnpm start` keep the usual output.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  cacheComponents: true,
  transpilePackages: [
    "@takewon/step-catalog",
    "@takewon/automation-core",
    "@takewon/timeline-export",
    "@takewon/review-core",
    "@takewon/style-library",
  ],
  partialPrefetching: true,
  // Pages load only the parts of the shared packages they use: without this, one import
  // from @takewon/automation-core brought in the whole step catalog (about 270 KB).
  experimental: {
    optimizePackageImports: ["@takewon/automation-core", "@takewon/step-catalog"],
  },
  async headers() {
    return [
      // Every page but the chat apps' upload pages, which they show inside themselves.
      { source: "/:path((?!upload/|discord-activity$).*)", headers: SECURITY_HEADERS },
      { source: "/upload/:token", headers: UPLOAD_PAGE_HEADERS },
      { source: "/discord-activity", headers: DISCORD_ACTIVITY_HEADERS },
      // The service worker is always checked for a newer copy, and may only run this site's
      // own code.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Discord opens an Activity at the root of its "/" mapping, with these two in the
      // address: that is the upload page inside Discord.
      {
        source: "/",
        has: [
          { type: "query", key: "frame_id" },
          { type: "query", key: "instance_id" },
        ],
        destination: "/discord-activity",
        permanent: false,
      },
    ];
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
