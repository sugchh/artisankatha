import { runningAppEnv } from "@artisankatha/shared"
import type { NextConfig } from "next"
import { PHASE_DEVELOPMENT_SERVER } from "next/constants"

import { parseStorefrontEnv } from "./src/lib/env"
import { assetHeaders, securityHeaders } from "./src/lib/security-headers"

// Next.js has read .env.local by now. A process that runs as development fills what that file
// doesn't hold from .env.example. One that runs as none reads nothing more (ADR 0023).
if (runningAppEnv(process.env) === "development") process.loadEnvFile(".env.example")
// The public values, checked as a build checks them: a build stops here when one is missing.
const site = parseStorefrontEnv(process.env, "build").public

// Where the photographs live: the one folder that Medusa's file provider serves them from.
const photographs = new URL("/static/**", site.mediaUrl)

const nextConfig: NextConfig = {
  // Cache Components: a part that reads nothing per request, or reads it in "use cache", is drawn
  // ahead of time, and a page that reads the request says how it waits (ADR 0048). Partial
  // Prefetching goes with it: a link prefetches its page's static shell, once for each page.
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Next.js 16.5's next dev writes AGENTS.md, notes for coding agents, and its upgrade reminders
  // stop an agent's next dev or next build. The repo has its own guidance and takes upgrades from
  // Dependabot, so both stay off, and next dev removes the file it wrote before.
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: {
    // AVIF for a browser that reads it, and WebP for the others.
    formats: ["image/avif", "image/webp"],
    // The storefront resizes a photograph from this address and from no other.
    remotePatterns: [photographs],
    // Next.js refuses to fetch from a private address. Allow that only for localhost.
    dangerouslyAllowLocalIP: photographs.hostname === "localhost",
  },
}

// Next.js calls this with the phase it runs in. The security headers (ADR 0105) are worked out when
// the build runs, with the build's site and media addresses in the policy. Only next dev runs in
// the development server's phase, whatever NODE_ENV a shell has set.
export default function config(phase: string): NextConfig {
  const options = {
    siteUrl: site.siteUrl,
    mediaUrl: site.mediaUrl,
    development: phase === PHASE_DEVELOPMENT_SERVER,
  }
  return {
    ...nextConfig,
    async headers() {
      return [
        // Every answer that can be a document: a page, a route handler, a missing address.
        { source: "/((?!_next/static/).*)", headers: securityHeaders(options) },
        // The build's own files: a script, the stylesheet, a font.
        { source: "/_next/static/:path*", headers: assetHeaders() },
      ]
    },
  }
}
