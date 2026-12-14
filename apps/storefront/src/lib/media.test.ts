import { describe, expect, it } from "vitest"

import { behindCloudflare, imageConfig, mediaUrls } from "./media"

// The build's media origins and the loader's mode they decide (04 E.8,
// ADR-116): one origin everywhere a store is deployed, and two on a
// development machine whose backend keeps the seed's photographs in its
// static folder and stores new uploads on R2.
describe("mediaUrls", () => {
  it("reads one origin", () => {
    expect(mediaUrls("https://media.artisankatha.com").map(String)).toEqual([
      "https://media.artisankatha.com/",
    ])
  })

  it("reads several, parted by commas", () => {
    expect(
      mediaUrls("http://localhost:9000, https://pub-example.r2.dev").map((url) => url.origin)
    ).toEqual(["http://localhost:9000", "https://pub-example.r2.dev"])
  })

  it("reads none from a build without the value", () => {
    expect(mediaUrls(undefined)).toEqual([])
    expect(mediaUrls("")).toEqual([])
  })
})

describe("behindCloudflare", () => {
  it("is an HTTPS origin off a localhost name: the R2 custom domain", () => {
    expect(behindCloudflare(mediaUrls("https://media.artisankatha.com"))).toBe(true)
  })

  it("is not the local file provider of development and CI", () => {
    expect(behindCloudflare(mediaUrls("http://localhost:9000"))).toBe(false)
    expect(behindCloudflare(mediaUrls("http://media.localhost:9000"))).toBe(false)
    expect(behindCloudflare(mediaUrls("https://localhost:9000"))).toBe(false)
  })

  it("is not a development machine's two origins, whose site has no zone in front of it", () => {
    expect(behindCloudflare(mediaUrls("http://localhost:9000,https://pub-example.r2.dev"))).toBe(
      false
    )
  })

  it("is not a build without a media origin", () => {
    expect(behindCloudflare([])).toBe(false)
  })

  // The store's own: R2's r2.dev address is Cloudflare's, but no zone of yours serves it, so no
  // edge resizes a photograph there (ADR 0115).
  it("is not R2's development address on r2.dev, which no zone of the store's serves", () => {
    expect(behindCloudflare(mediaUrls("https://pub-example.r2.dev"))).toBe(false)
  })
})

// The store's own (ADR 0115): the images part of next.config.ts for each kind of build.
describe("imageConfig", () => {
  it("has Next.js resize from Medusa's folder and R2's address on a Mac", () => {
    const images = imageConfig(mediaUrls("http://localhost:9000,https://pub-example.r2.dev"))
    expect(images?.loader).toBeUndefined()
    expect(images?.remotePatterns?.map(String)).toEqual([
      "http://localhost:9000/static/**",
      "https://pub-example.r2.dev/**",
    ])
    expect(images?.dangerouslyAllowLocalIP).toBe(true)
  })

  it("allows no private address when no local name is given", () => {
    expect(imageConfig(mediaUrls("https://pub-example.r2.dev"))?.dangerouslyAllowLocalIP).toBe(
      false
    )
  })

  it("sends every photograph to the edge at its five widths behind Cloudflare", () => {
    expect(imageConfig(mediaUrls("https://media.artisankatha.com"))).toEqual({
      loader: "custom",
      loaderFile: "./src/lib/image-loader.ts",
      deviceSizes: [480, 640, 960, 1280, 1600],
    })
  })
})
