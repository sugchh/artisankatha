import { AVAILABILITY_MAX_VARIANTS } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { sessionHeaders } from "@/lib/data/session"
import { readCartId } from "@/lib/medusa/cookies"
import { readStore } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

import { readAvailability, readViewerAvailability } from "./availability"

// The live read of each variant's state (ADR 0137), with the Store API read and the cart cookie
// stubbed. These are the store's own cases, in place of the cases of the two Store API stock reads
// it replaced: one read at each request, never cached, the viewer's bag named when there is one, a
// bag the route refuses read as none, and a read that fails reported and read as none.

const { connection } = vi.hoisted(() => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/server", () => ({ connection }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/data/session", () => ({
  sessionHeaders: vi.fn(async () => ({ authorization: "Bearer jwt" })),
}))
vi.mock("@/lib/medusa/cookies", () => ({ readCartId: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))

const store = vi.mocked(readStore)
const BAG = "cart_01KB2Z6X4Q8MJ3T5V7W9Y0A1C2"

beforeEach(() => {
  vi.clearAllMocks()
})

describe("readAvailability", () => {
  it("reads each variant's state and count in one read at each request, as any visitor sees them", async () => {
    store.mockResolvedValue({
      variants: [
        { variant_id: "variant_01", state: "in_stock", available_quantity: 2 },
        { variant_id: "variant_02", state: "temporarily_reserved", available_quantity: 0 },
      ],
    })

    const live = await readAvailability(["variant_01", "variant_02", "variant_03"])

    expect(live.get("variant_01")).toEqual({ state: "in_stock", available_quantity: 2 })
    expect(live.get("variant_02")).toEqual({
      state: "temporarily_reserved",
      available_quantity: 0,
    })
    // A variant the answer leaves out has no read: the page falls back to the catalogue's answer.
    expect(live.has("variant_03")).toBe(false)
    expect(store).toHaveBeenCalledOnce()
    expect(connection.mock.invocationCallOrder[0]).toBeLessThan(
      store.mock.invocationCallOrder[0] ?? 0
    )
    const [, path, query, headers] = store.mock.calls[0] ?? []
    expect(path).toBe("/store/availability")
    expect(query).toEqual({ variant_id: ["variant_01", "variant_02", "variant_03"] })
    // No bag, no token: the answer is the same for every visitor.
    expect(headers).toBeUndefined()
    expect(sessionHeaders).not.toHaveBeenCalled()
  })

  it("names the viewer's bag, with the shopper's token, so their own hold never counts against them", async () => {
    store.mockResolvedValue({ variants: [] })

    await readAvailability(["variant_01"], BAG)

    const [, , query, headers] = store.mock.calls[0] ?? []
    expect(query).toEqual({ variant_id: ["variant_01"], cart_id: BAG })
    expect(headers).toEqual({ authorization: "Bearer jwt" })
  })

  it("asks for each variant once and no more than the route takes, and reads nothing for none", async () => {
    store.mockResolvedValue({ variants: [] })
    const many = Array.from({ length: AVAILABILITY_MAX_VARIANTS + 2 }, (_, i) => `variant_${i}`)

    await readAvailability(["variant_0", ...many])

    const [, , query] = store.mock.calls[0] ?? []
    expect(query?.variant_id).toEqual(many.slice(0, AVAILABILITY_MAX_VARIANTS))
    store.mockClear()
    expect((await readAvailability([])).size).toBe(0)
    expect(store).not.toHaveBeenCalled()
  })

  it("reports a read that fails and gives no read, so the page and the bag still open", async () => {
    store.mockRejectedValue(new FetchError("Bad Gateway", "Bad Gateway", 502))

    expect((await readAvailability(["variant_01"], BAG)).size).toBe(0)
    expect(reportFailure).toHaveBeenCalledWith("stock_read_failed", expect.any(FetchError))
  })

  it("asks again without the bag when the route doesn't find it the caller's, as when the cookie outlived the session", async () => {
    store
      .mockRejectedValueOnce(new FetchError("Not Found", "Not Found", 404))
      .mockResolvedValueOnce({
        variants: [{ variant_id: "variant_01", state: "in_stock", available_quantity: 2 }],
      })

    const live = await readAvailability(["variant_01"], BAG)

    expect(live.get("variant_01")).toEqual({ state: "in_stock", available_quantity: 2 })
    expect(store.mock.calls.map(([, , query]) => query)).toEqual([
      { variant_id: ["variant_01"], cart_id: BAG },
      { variant_id: ["variant_01"] },
    ])
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("asks again as any visitor once the session is over", async () => {
    store
      .mockRejectedValueOnce(new FetchError("Unauthorized", "Unauthorized", 401))
      .mockResolvedValueOnce({
        variants: [{ variant_id: "variant_01", state: "in_stock", available_quantity: 2 }],
      })

    const live = await readAvailability(["variant_01"], BAG)

    expect(live.get("variant_01")).toEqual({ state: "in_stock", available_quantity: 2 })
    const [, , query, headers] = store.mock.calls[1] ?? []
    expect([query, headers]).toEqual([{ variant_id: ["variant_01"] }, undefined])
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("lets a prerender's stop through, unreported", async () => {
    const stopped = new Error("The prerender stopped")
    connection.mockRejectedValueOnce(stopped)

    await expect(readAvailability(["variant_01"])).rejects.toBe(stopped)
    expect(reportFailure).not.toHaveBeenCalled()
  })
})

describe("readViewerAvailability", () => {
  it("names the bag the cart cookie names, so a page asks without waiting for the bag's read", async () => {
    vi.mocked(readCartId).mockResolvedValue(BAG)
    store.mockResolvedValue({ variants: [] })

    await readViewerAvailability(["variant_01"])

    const [, , query, headers] = store.mock.calls[0] ?? []
    expect(query).toEqual({ variant_id: ["variant_01"], cart_id: BAG })
    expect(headers).toEqual({ authorization: "Bearer jwt" })
  })

  it("asks as any visitor without a cart cookie", async () => {
    vi.mocked(readCartId).mockResolvedValue(null)
    store.mockResolvedValue({ variants: [] })

    await readViewerAvailability(["variant_01"])

    const [, , query, headers] = store.mock.calls[0] ?? []
    expect(query).toEqual({ variant_id: ["variant_01"] })
    expect(headers).toBeUndefined()
  })
})
