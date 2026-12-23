/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The desktop app ships its own small server, built apart from the website's .next.
  ...(process.env.ATELIER_DESKTOP ? { output: "standalone", distDir: ".next-desktop" } : {}),
  // Pixi.js ships modern ESM; keep it out of server bundling paths.
  webpack: (config) => {
    config.externals = [...(config.externals || [])];
    return config;
  },
};

export default nextConfig;
