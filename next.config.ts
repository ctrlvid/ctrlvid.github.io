import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Plain files, so any web host will do. Everything runs in the browser.
  output: "export",
  // Makes /videos/index.html, which every host finds at /videos/.
  trailingSlash: true,
  // For a site in a folder, like GitHub Pages: BASE_PATH=/ctrlvid
  basePath: process.env.BASE_PATH || undefined,
  images: { unoptimized: true },
  agentRules: false,
  turbopack: {
    root: import.meta.dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
