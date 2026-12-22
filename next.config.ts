import path from "node:path";
import type { NextConfig } from "next";

const GUIDE_PAGES = ["boxing-workouts", "muay-thai-workouts", "mma-workouts", "round-timer", "calorie-tracker-uae", "food-diary"];

const nextConfig: NextConfig = {
  /* config options here */
  webpack(config) {
    config.resolve.alias["@"] = path.join(process.cwd(), "src");
    return config;
  },
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    // Serve the Sportlab app at the root URL directly, so link previews and
    // slow connections never see the old placeholder page.
    // Landing pages for search live in public/guides and are served at clean URLs.
    const guides = GUIDE_PAGES.map((slug) => ({ source: `/${slug}`, destination: `/guides/${slug}.html` }));
    return { beforeFiles: [{ source: "/", destination: "/index.html" }, ...guides], afterFiles: [], fallback: [] };
  },
  async redirects() {
    // Old links (and installed apps) that open /index.html land on the clean root URL.
    return [
      { source: "/index.html", destination: "/", permanent: false },
      { source: "/guides/:slug.html", destination: "/:slug", permanent: true },
      // The Arabic page was removed; send old links home.
      { source: "/ar", destination: "/", permanent: true },
      // Short link to share with members: opens the review form in Profile.
      { source: "/review", destination: "/?tab=profile#review", permanent: false },
      { source: "/reviews", destination: "/?tab=profile#review", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        // Only getsportlab.com should appear in search results, not the vercel.app copies.
        source: "/:path*",
        has: [{ type: "host", value: ".*\\.vercel\\.app" }],
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        // Hero video and poster: file names change whenever the content does.
        source: "/media/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Content-Type", value: "application/manifest+json" }],
      },
      {
        source: "/.well-known/apple-developer-merchantid-domain-association",
        headers: [
          { key: "Content-Type", value: "text/plain" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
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
