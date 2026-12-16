import { FetchError } from "@medusajs/js-sdk"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { connection } from "next/server"

import { readStore, storePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

import { readPauseNotice } from "./storefront"

// The old store's test of the pause notice's reader: the store's switches as GET /store/storefront
// answers them, written as the one sentence, on the day the page is drawn.

vi.mock("server-only", () => ({}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))

const store = vi.mocked(readStore)
const answer = (ordering_paused: boolean, paused_until: string | null) => ({
  store: { name: "ArtisanKatha", ordering_paused, paused_until },
})

beforeEach(() => {
  vi.clearAllMocks()
  // 10:00 IST on Wednesday 7 October 2026.
  vi.useFakeTimers({ now: new Date("2026-10-07T04:30:00Z"), toFake: ["Date"] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("readPauseNotice", () => {
  it("writes the notice with the date ordering reopens while the store is paused", async () => {
    store.mockResolvedValue(answer(true, "2026-10-12"))

    expect(await readPauseNotice()).toBe("Checkout is paused until Monday 12 October.")
    expect(store).toHaveBeenCalledWith(expect.anything(), storePath`/store/storefront`)
  })

  it("writes the notice for now while the store is paused with no date", async () => {
    store.mockResolvedValue(answer(true, null))

    expect(await readPauseNotice()).toBe("Checkout is paused for now.")
  })

  // The store's own: without the wait, a page whose other reads are slower than this one answers
  // 500.
  it("waits for a request before it reads the switches or the clock", async () => {
    let request = () => {}
    vi.mocked(connection).mockReturnValueOnce(new Promise((resolve) => (request = resolve)))
    store.mockResolvedValue(answer(true, null))

    const notice = readPauseNotice()
    await Promise.resolve()
    expect(store).not.toHaveBeenCalled()
    request()
    expect(await notice).toBe("Checkout is paused for now.")
  })

  it("writes nothing while ordering is open", async () => {
    store.mockResolvedValue(answer(false, null))

    expect(await readPauseNotice()).toBeNull()
  })

  it("shows no pause when the switches cannot be read, and reports the failure", async () => {
    const failure = new FetchError("Internal Server Error", "Internal Server Error", 500)
    store.mockRejectedValue(failure)

    expect(await readPauseNotice()).toBeNull()
    expect(reportFailure).toHaveBeenCalledWith("storefront_read_failed", failure)
  })
})
