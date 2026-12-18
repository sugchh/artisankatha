import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readAttempt } from "@/lib/data/attempt"
import { readSession } from "@/lib/data/session"
import { clearCartId, readCartId } from "@/lib/medusa/cookies"
import { attemptAnswer as attempt } from "@/lib/order.fixtures"

import { GET } from "./route"

// The confirmation poll's route handler (04 E.3): no-store, the attempt read
// with the cart cookie's header (the attempt route answers any other caller
// 404, the D.3 matrix), the cookie swap when the attempt has converted, and
// an answer that keeps the poll going while the backend cannot be read.
//
// The old store's route.test.ts. Its changes: the attempt is read with the shopper's session, and
// without one the poll stops, as it did without a cart (ADR 0098); once converted the browser drops
// the cart cookie, only while it still names the bag that became the order, and the answer names
// the order's page by its id, since an order's page reads the account's order and no view token
// exists (ADR 0138), so the case that the browser never gets the view token becomes one that the
// answer carries the state and the path alone. Every answer about the payment is a 200, and any
// other status no answer, so "ended" comes as a 200. The cases for a newer bag, for a session
// Medusa no longer takes and for the backend's own limit are the store's.

vi.mock("server-only", () => ({}))
vi.mock("@/lib/data/attempt", () => ({ readAttempt: vi.fn() }))
vi.mock("@/lib/data/session", () => ({ readSession: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({ clearCartId: vi.fn(), readCartId: vi.fn() }))

const read = vi.mocked(readAttempt)
const session = vi.mocked(readSession)
const clear = vi.mocked(clearCartId)
const cart = vi.mocked(readCartId)

const placed = attempt({ status: "converted", order: { id: "order_1" } })

const get = (id: string) =>
  GET(new Request(`http://storefront.localhost:8080/api/attempts/${id}`), {
    params: Promise.resolve({ id }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  session.mockResolvedValue({ token: "a-token", customerId: "cus_1" })
  // The cookie names the bag the attempt was for.
  cart.mockResolvedValue("cart_1")
})

describe("GET /api/attempts/[id]", () => {
  it("keeps the poll going while the attempt settles, and is never stored", async () => {
    read.mockResolvedValue(attempt())
    const response = await get("pa_1")
    expect(read).toHaveBeenCalledWith("pa_1")
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ state: "confirming" })
    expect(clear).not.toHaveBeenCalled()
  })

  it("drops the cart cookie once the attempt has converted, and names the order's page", async () => {
    read.mockResolvedValue(placed)
    const response = await get("pa_1")
    expect(clear).toHaveBeenCalledTimes(1)
    expect(await response.json()).toEqual({ state: "placed", href: "/order/confirmed/order_1" })
  })

  it("hands the browser the state and the order's path alone", async () => {
    read.mockResolvedValue(placed)
    const body = (await (await get("pa_1")).json()) as Record<string, unknown>
    expect(Object.keys(body).toSorted()).toEqual(["href", "state"])
    expect(JSON.stringify(body)).not.toContain("pa_1")
    expect(JSON.stringify(body)).not.toContain("cart_1")
  })

  it("stops the poll for an attempt that is not this shopper's, or without a session", async () => {
    read.mockResolvedValue(null)
    const notOurs = await get("pa_2")
    expect(notOurs.status).toBe(200)
    expect(await notOurs.json()).toEqual({ state: "ended" })

    session.mockResolvedValue(null)
    read.mockClear()
    const noSession = await get("pa_1")
    expect(noSession.status).toBe(200)
    expect(await noSession.json()).toEqual({ state: "ended" })
    expect(read).not.toHaveBeenCalled()
  })

  it("stops the poll for an attempt that ended without an order", async () => {
    read.mockResolvedValue(attempt({ status: "refund_pending" }))
    expect(await (await get("pa_1")).json()).toEqual({ state: "ended" })
  })

  it("keeps the poll going, with 503, while the backend cannot be read", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    read.mockRejectedValue(new FetchError("Bad Gateway", "Bad Gateway", 502))
    const response = await get("pa_1")
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ state: "confirming" })
    expect(errors).toHaveBeenCalledWith("attempt_poll_failed", { name: "Error", status: 502 })
    errors.mockRestore()
  })

  it("keeps a bag filled since the payment, naming the order all the same", async () => {
    // The cookie names a newer bag, or none.
    for (const now of ["cart_2", null]) {
      cart.mockResolvedValue(now)
      read.mockResolvedValue(placed)
      expect(await (await get("pa_1")).json()).toEqual({
        state: "placed",
        href: "/order/confirmed/order_1",
      })
    }
    expect(clear).not.toHaveBeenCalled()
  })

  it("stops the poll when Medusa no longer takes the session, so the page asks for a sign-in", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    read.mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
    const response = await get("pa_1")
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: "ended" })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it("keeps the poll going past the backend's limit on reads, which a shopper's own tabs reach, and reports none", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    read.mockRejectedValue(new FetchError("Too Many Requests", "Too Many Requests", 429))
    const response = await get("pa_1")
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ state: "confirming" })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })
})
