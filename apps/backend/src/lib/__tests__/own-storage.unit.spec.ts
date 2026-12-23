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

  it("are the backend's own folder's too outside production, from before R2", () => {
    const mac = ownStorage(settings("development", "https://pub-1.r2.dev"))
    expect(isOwnFile("https://pub-1.r2.dev/dev/saree.webp", mac)).toBe(true)
    expect(isOwnFile("http://localhost:9000/static/saree.webp", mac)).toBe(true)
    expect(isOwnFile("http://localhost:9000/app/logo.webp", mac)).toBe(false)
  })
})
