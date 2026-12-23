import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // New entries are shown straight from the Blob inbox until they're synced.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.public.blob.vercel-storage.com",
        pathname: "/inbox/**",
      },
    ],
  },
  // The photos are served as static files; without this they'd also be copied
  // into every server function, which Vercel caps at 250MB. Their dimensions
  // come from content/memories.json instead (see lib/imageSize.ts).
  outputFileTracingExcludes: {
    "/*": ["public/memories/**/*", "public/uploads/**/*"],
  },
  experimental: {
    // Only matters locally: in production files go from the browser straight
    // to Vercel Blob, never through a server action.
    serverActions: { bodySizeLimit: "160mb" },
  },
};

export default nextConfig;
