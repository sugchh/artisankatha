import type { ImageLoaderProps } from "next/image"

// The deployed store's image loader (ADR 0115). Once the store and its photographs are served
// from the store's own domain on Cloudflare, every photograph is resized at Cloudflare's edge,
// through the zone's own image path with the photograph's address after it, at one of five widths
// and one quality. Five widths keep a catalogue of a few hundred photographs inside Cloudflare's
// free 5,000 resizings a month: format and quality don't count as new ones. next.config.ts turns
// this loader on only for such a build (lib/media.ts). On your Mac and on GitHub, Next.js's own
// resizer does the work.
export const IMAGE_WIDTHS = [480, 640, 960, 1280, 1600] as const
export const IMAGE_QUALITY = 75

type ImageWidth = (typeof IMAGE_WIDTHS)[number]

/** The smallest of the five widths that is at least the one asked for. */
export function imageWidth(width: number): ImageWidth {
  return (
    IMAGE_WIDTHS.find((candidate) => candidate >= width) ?? IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1]!
  )
}

export default function imageLoader({ src, width }: ImageLoaderProps): string {
  const source = src.startsWith("/") ? src.slice(1) : src
  return `/cdn-cgi/image/width=${imageWidth(width)},quality=${IMAGE_QUALITY},format=auto/${source}`
}
