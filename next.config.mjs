import { readFileSync } from "node:fs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Lets a page that's been open a while see that the live site has moved on.
  env: {
    ATELIER_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA ?? "",
    ATELIER_VERSION: JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version,
  },
  // The desktop app ships its own small server, built apart from the website's .next.
  ...(process.env.ATELIER_DESKTOP ? { output: "standalone", distDir: ".next-desktop" } : {}),
  // Pixi.js ships modern ESM; keep it out of server bundling paths.
  webpack: (config) => {
    config.externals = [...(config.externals || [])];
    return config;
  },
};

export default nextConfig;
