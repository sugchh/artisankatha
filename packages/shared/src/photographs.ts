import { isPublicHttpsUrl } from "./env"

// A photograph's smaller copies, which Cloudflare makes at the shop's own zone once the store and
// its photographs are served from the store's own domain (ADR 0115). The storefront's image loader
// writes their addresses for a shopper, and the backend says for Admin's About editor where they are
// (ADR 0175).

/**
 * The widths a photograph is resized to, in px. Five keep a catalogue of a few hundred photographs
 * inside Cloudflare's free 5,000 resizings a month: format and quality don't count as new ones.
 */
export const IMAGE_WIDTHS = [480, 640, 960, 1280, 1600] as const
export const IMAGE_QUALITY = 75
export type ImageWidth = (typeof IMAGE_WIDTHS)[number]

/**
 * Whether Cloudflare's edge resizes a store's photographs, by the addresses they are served from, and
 * the shop's own where the caller adds it: every one is https on a public host, and none is on r2.dev.
 * A local name is the backend's folder, which no zone serves, and r2.dev is Cloudflare's own name,
 * outside any zone of the store's.
 */
export function behindCloudflare(addresses: readonly URL[]): boolean {
  return (
    addresses.length > 0 &&
    addresses.every((url) => isPublicHttpsUrl(url.href) && !url.hostname.endsWith(".r2.dev"))
  )
}

/** The path on the shop's zone that goes before a photograph's address for its copy at a width. */
export const copiesPath = (width: ImageWidth) =>
  `/cdn-cgi/image/width=${width},quality=${IMAGE_QUALITY},format=auto/`
