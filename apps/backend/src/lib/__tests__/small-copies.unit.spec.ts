import type { BackendConfig } from "../../config/env"
import { smallCopiesAt } from "../small-copies"

// Where Admin's About editor loads a photograph's 480 px copy (ADR 0175), on a store with a resizer
// and on one without. No test reaches the live resizer: the storefront's image-loader.test.ts holds
// the same path, and deploy/live.mjs asks the live store for it.

const settings = (fileUrl: string | undefined, storefrontUrl: string) =>
  ({ phase: "run", s3: fileUrl && { fileUrl }, storefrontUrl }) as BackendConfig
const PHOTOGRAPH = "/live/kantha-saree-01KD.webp"

describe("a photograph's small copy", () => {
  it("is the shop's own on the live store, whose photographs Cloudflare resizes", () => {
    const live = settings("https://media.artisankatha.com", "https://artisankatha.com")
    expect(`${smallCopiesAt(live)}https://media.artisankatha.com${PHOTOGRAPH}`).toBe(
      "https://artisankatha.com/cdn-cgi/image/width=480,quality=75,format=auto/https://media.artisankatha.com/live/kantha-saree-01KD.webp"
    )
  })

  it("is the original on a store with no resizer: the backend's folder, r2.dev, or a shop on a Mac", () => {
    for (const [fileUrl, storefrontUrl] of [
      [undefined, "https://artisankatha.com"],
      ["https://pub-1.r2.dev", "http://localhost:3000"],
      ["https://pub-1.r2.dev", "https://artisankatha.com"],
      ["https://media.artisankatha.com", "http://localhost:3000"],
    ] as const) {
      expect([fileUrl, storefrontUrl, smallCopiesAt(settings(fileUrl, storefrontUrl))]).toEqual([
        fileUrl,
        storefrontUrl,
        "",
      ])
    }
  })
})
