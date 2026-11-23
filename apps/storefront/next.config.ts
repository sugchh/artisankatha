import type { NextConfig } from "next"

// Where the photographs live. In development Medusa keeps the files that Admin uploads,
// and serves them from the backend on this Mac.
const photographs = new URL("http://localhost:9000/static/**")

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    // AVIF for a browser that reads it, and WebP for the others.
    formats: ["image/avif", "image/webp"],
    // The storefront resizes a photograph from this address and from no other.
    remotePatterns: [photographs],
    // Next.js refuses to fetch from a private address. Allow that only for localhost.
    dangerouslyAllowLocalIP: photographs.hostname === "localhost",
  },
}

export default nextConfig
