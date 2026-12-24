import type { BackendConfig } from "../../config/env"
import { isOwnFile, ownStorage } from "../own-storage"

// Which photograph addresses are the store's own when R2 keeps its files, as on the live store. The
// tests on Postgres keep theirs in the backend's own folder (ADR 0115), so about.spec.ts reads that
// half, with an address that Medusa's upload route really gave.

const settings = (appEnv: string, fileUrl: string) =>
  ({ phase: "run", appEnv, s3: { fileUrl } }) as BackendConfig

describe("the store's own files", () => {
  const LIVE = ownStorage(settings("production", "https://media.artisankatha.test"))

  it("are R2's alone in production", () => {
    expect(isOwnFile("https://media.artisankatha.test/live/saree-01KD.webp", LIVE)).toBe(true)
    for (const other of [
      "http://media.artisankatha.test/live/saree.webp",
      "https://media.artisankatha.test.example.com/live/saree.webp",
      "https://media.artisankatha.test@example.com/live/saree.webp",
      "https://example.com/https://media.artisankatha.test/live/saree.webp",
      "http://localhost:9000/static/saree.webp",
      "saree.webp",
    ]) {
      expect([other, isOwnFile(other, LIVE)]).toEqual([other, false])
    }
  })

  it("have the address the storage wrote, so nothing in it is read another way inside a copy's", () => {
    for (const other of [
      "https://media.artisankatha.test/../../../https://example.com/x.png",
      "https://media.artisankatha.test/%2e%2e/%2e%2e/https://example.com/x.png",
      "https://media.artisankatha.test/a 1x, https://example.com/x.png 2x",
    ]) {
      expect([other, isOwnFile(other, LIVE)]).toEqual([other, false])
    }
  })

  it("are never behind a slash the address hides, nor Cloudflare's resizer on the same host", () => {
    for (const other of [
      "https://media.artisankatha.test/live%2fsaree.webp",
      "https://media.artisankatha.test/%2E%2E%2F%2E%2E%2Fhttps:%2F%2Fexample.com%2Fx.png",
      "https://media.artisankatha.test/live/..%5csaree.webp",
      "https://media.artisankatha.test/cdn-cgi/image/width=480/https://example.com/x.png",
      "https://media.artisankatha.test/%63dn-cgi/image/width=480/https://example.com/x.png",
      "https://media.artisankatha.test//CDN-CGI/image/width=480/https://example.com/x.png",
      "https://media.artisankatha.test/live/100%.webp",
    ]) {
      expect([other, isOwnFile(other, LIVE)]).toEqual([other, false])
    }
  })

  it("keep the name the operator's file had, as the storage writes it", () => {
    const named = "https://media.artisankatha.test/live/100%25%20silk%2C%20blue%20(1)-01KD.webp"
    expect(isOwnFile(named, LIVE)).toBe(true)
  })

  it("are the backend's own folder's too outside production, from before R2", () => {
    const mac = ownStorage(settings("development", "https://pub-1.r2.dev"))
    expect(isOwnFile("https://pub-1.r2.dev/dev/saree.webp", mac)).toBe(true)
    expect(isOwnFile("http://localhost:9000/static/saree.webp", mac)).toBe(true)
    expect(isOwnFile("http://localhost:9000/app/logo.webp", mac)).toBe(false)
  })
})
