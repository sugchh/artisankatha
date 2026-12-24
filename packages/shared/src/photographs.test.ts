import { describe, expect, it } from "vitest"

import { IMAGE_QUALITY, IMAGE_WIDTHS, behindCloudflare, copiesPath } from "./photographs"

// The storefront's own cases of these stay in its media.test.ts and image-loader.test.ts.
describe("a photograph's smaller copies", () => {
  it("are Cloudflare's when every address is https on a public host and none is on r2.dev", () => {
    const urls = (...addresses: string[]) => addresses.map((address) => new URL(address))
    expect(behindCloudflare(urls("https://media.artisankatha.com"))).toBe(true)
    expect(
      behindCloudflare(urls("https://media.artisankatha.com", "https://artisankatha.com"))
    ).toBe(true)
    expect(behindCloudflare(urls("https://media.artisankatha.com", "http://localhost:3000"))).toBe(
      false
    )
    expect(behindCloudflare(urls("https://pub-example.r2.dev"))).toBe(false)
    expect(behindCloudflare([])).toBe(false)
  })

  it("stand on the shop's zone at the path that goes before the photograph's address", () => {
    expect(copiesPath(IMAGE_WIDTHS[0])).toBe("/cdn-cgi/image/width=480,quality=75,format=auto/")
    expect(IMAGE_WIDTHS).toEqual([480, 640, 960, 1280, 1600])
    expect(IMAGE_QUALITY).toBe(75)
  })
})
