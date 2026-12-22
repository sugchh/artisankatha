import path from "node:path"

import { runningAppEnv } from "@artisankatha/shared"
import type { NextConfig } from "next"
import { PHASE_DEVELOPMENT_SERVER } from "next/constants"

import { parseStorefrontEnv } from "./src/lib/env"
import { imageConfig, mediaUrls } from "./src/lib/media"
import { assetHeaders, securityHeaders } from "./src/lib/security-headers"

// Next.js has read .env.local by now. A process that runs as development fills what that file
// doesn't hold from .env.example. One that runs as none reads nothing more (ADR 0023).
if (runningAppEnv(process.env) === "development") process.loadEnvFile(".env.example")
// The public values, checked as a build checks them: a build stops here when one is missing.
const site = parseStorefrontEnv(process.env, "build").public

const nextConfig: NextConfig = {
  // Cache Components: a part that reads nothing per request, or reads it in "use cache", is drawn
  // ahead of time, and a page that reads the request says how it waits (ADR 0048). Partial
  // Prefetching goes with it: a link prefetches its page's static shell, once for each page.
  cacheComponents: true,
  partialPrefetching: true,
  // The image runs the standalone server: next build copies into .next/standalone the server and
  // only the files it reads, traced from the repo's root, so the workspace's packages keep the
  // places they have under npm ci. The image copies .next/static, public and content beside it
  // (ADR 0146). next start still serves the build, with a warning, for the browser tests and the
  // speed run.
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  poweredByHeader: false,
  // Next.js 16.5's next dev writes AGENTS.md, notes for coding agents, and its upgrade reminders
  // stop an agent's next dev or next build. The repo has its own guidance and takes upgrades from
  // Dependabot, so both stay off, and next dev removes the file it wrote before.
  agentRules: false,
  // serverSourceMaps writes a map beside each of the server's files, which next build shortens to
  // one line each. With it an error report names a file and a line (ADR 0150). A browser never gets
  // one.
  // next dev also reports a page that waits with no loading.tsx in its own folder, though it shows
  // the loader of a folder above (ADR 0159). manual-warning keeps that report to a page that exports
  // instant.
  experimental: {
    agentUpgrade: false,
    serverSourceMaps: true,
    instantInsights: { validationLevel: "manual-warning" },
  },
  // Who resizes the photographs, and from where (lib/media.ts, ADR 0115).
  images: imageConfig(mediaUrls(site.mediaUrl)),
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
