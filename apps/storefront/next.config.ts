import type { NextConfig } from "next"

import { parseStorefrontEnv } from "./src/lib/env"

// Next.js has read .env.local by now. In development, a value that file doesn't hold comes from
// .env.example, so a fresh clone builds and starts. Production has no such fallback (ADR 0018).
if ((process.env.APP_ENV || "development") === "development") process.loadEnvFile(".env.example")

// The public values, checked as a build checks them: a build stops here when one is missing.
const site = parseStorefrontEnv(process.env, "build").public

// Where the photographs live: the one folder that Medusa's file provider serves them from.
const photographs = new URL("/static/**", site.mediaUrl)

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
