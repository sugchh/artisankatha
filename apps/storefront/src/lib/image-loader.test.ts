import { describe, expect, it } from "vitest"

import imageLoader, { IMAGE_QUALITY, IMAGE_WIDTHS, imageWidth } from "./image-loader"

// 04 E.8: five widths, one quality, the Cloudflare path on the zone with the
// source appended.
describe("the image loader", () => {
  it("rounds every requested width up to one of the five", () => {
    expect(imageWidth(1)).toBe(480)
    expect(imageWidth(480)).toBe(480)
    expect(imageWidth(481)).toBe(640)
    expect(imageWidth(700)).toBe(960)
    expect(imageWidth(1600)).toBe(1600)
    expect(imageWidth(4000)).toBe(1600)
    expect(IMAGE_WIDTHS).toEqual([480, 640, 960, 1280, 1600])
    expect(IMAGE_QUALITY).toBe(75)
  })

  it("transforms a photograph on the media origin through the zone's image path", () => {
    expect(
      imageLoader({ src: "https://media.artisankatha.com/kantha-1.webp", width: 700, quality: 60 })
    ).toBe(
      "/cdn-cgi/image/width=960,quality=75,format=auto/https://media.artisankatha.com/kantha-1.webp"
    )
  })

  it("transforms one of the storefront's own files by its path", () => {
    expect(imageLoader({ src: "/plate.jpg", width: 1280 })).toBe(
      "/cdn-cgi/image/width=1280,quality=75,format=auto/plate.jpg"
    )
  })
})
