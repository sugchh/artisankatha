import { isLocalHost, isPublicHttpsUrl } from "@artisankatha/shared"
import type { NextConfig } from "next"

import { IMAGE_WIDTHS } from "./image-loader"

// Where the photographs the backend names are served from, and who resizes them (ADR 0115).
// NEXT_PUBLIC_MEDIA_URL holds one address, or several parted by commas: on your Mac, the backend's
// own folder, which keeps the photographs saved before R2, and the bucket's r2.dev address, where
// new uploads go. The security policy names each (security-headers.ts).

/** Each address in NEXT_PUBLIC_MEDIA_URL, in order; none when it is unset. */
export function mediaUrls(value: string | undefined): URL[] {
  return value ? value.split(",").map((url) => new URL(url.trim())) : []
}

/**
 * Whether a build's photographs are resized at Cloudflare's edge: every address is https on a
 * public host, and none is on r2.dev. A local name is the backend's folder, which no zone serves,
 * and r2.dev is Cloudflare's own name, outside any zone of the store's.
 */
export function behindCloudflare(media: readonly URL[]): boolean {
  return (
    media.length > 0 &&
    media.every((url) => isPublicHttpsUrl(url.href) && !url.hostname.endsWith(".r2.dev"))
  )
}

/**
 * next.config.ts's images for a build. Behind Cloudflare, the edge loader at its five widths.
 * Otherwise Next.js's own resizer, which fetches only from the addresses given: under /static on
 * a local name, where Medusa serves its folder, and all of R2's address, which serves nothing
 * else. Next.js answers 404 at its own resizer once a custom loader is set, so a build takes one.
 */
export function imageConfig(media: readonly URL[]): NextConfig["images"] {
  if (behindCloudflare(media)) {
    return {
      loader: "custom",
      loaderFile: "./src/lib/image-loader.ts",
      deviceSizes: [...IMAGE_WIDTHS],
    }
  }
  return {
    // AVIF for a browser that reads it, and WebP for the others.
    formats: ["image/avif", "image/webp"],
    remotePatterns: media.map(
      (url) => new URL(isLocalHost(url.hostname) ? "/static/**" : "/**", url)
    ),
    // Next.js refuses to fetch from a private address. Allow that only when a local name is given.
    dangerouslyAllowLocalIP: media.some((url) => isLocalHost(url.hostname)),
  }
}
