import { IMAGE_QUALITY, IMAGE_WIDTHS, copiesPath, type ImageWidth } from "@artisankatha/shared"
import type { ImageLoaderProps } from "next/image"

// The deployed store's image loader (ADR 0115). Once the store and its photographs are served
// from the store's own domain on Cloudflare, every photograph is resized at Cloudflare's edge,
// through the zone's own image path with the photograph's address after it, at one of five widths
// and one quality. The path and the widths are the shared package's, since Admin's About editor
// loads the same copies (ADR 0175). next.config.ts turns this loader on only for such a build
// (lib/media.ts). On your Mac and on GitHub, Next.js's own resizer does the work. The re-export
// is for the old cases in image-loader.test.ts.
export { IMAGE_QUALITY, IMAGE_WIDTHS }

/** The smallest of the five widths that is at least the one asked for. */
export function imageWidth(width: number): ImageWidth {
  return (
    IMAGE_WIDTHS.find((candidate) => candidate >= width) ?? IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1]!
  )
}

export default function imageLoader({ src, width }: ImageLoaderProps): string {
  return copiesPath(imageWidth(width)) + (src.startsWith("/") ? src.slice(1) : src)
}
