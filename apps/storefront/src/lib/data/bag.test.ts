import { STORE_FIELDS } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { headers } from "next/headers"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { sessionHeaders } from "@/lib/data/session"
import { readCartId } from "@/lib/medusa/cookies"
import { openStore, readStore } from "@/lib/medusa/request"

import { CART_FIELDS, readBag, readBagOrNone } from "./bag"

// The bag's reader (Issue 14): which cart it reads for the cookie, and what it takes as no bag,
// with the cookie and the Store API read stubbed. From the old repo's lib/data/cart.test.ts.

// The server-only guard is empty here, as in the wrapper's own test.
vi.mock("server-only", () => ({}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock("@/lib/medusa/cookies", () => ({ readCartId: vi.fn() }))
vi.mock("@/lib/data/session", () => ({ sessionHeaders: vi.fn(async () => undefined) }))
// A read that calls the SDK itself has no deadline, so the SDK here fails any case that tries.
vi.mock("@/lib/medusa/sdk", () => ({
  medusa: () => {
    throw new Error("A read goes through readStore, not the SDK")
  },
}))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
  openStore: vi.fn(),
}))

const cookie = vi.mocked(readCartId)
const store = vi.mocked(readStore)
const today = vi.mocked(openStore)

// A Medusa cart's id has 26 capital letters and digits after "cart_", or storePath refuses it.
const CART_ID = "cart_01KB2Z6X4Q8MJ3T5V7W9Y0A1C2"

const cart = (over: Record<string, unknown> = {}) => ({
  cart: {
    id: CART_ID,
    completed_at: null,
    item_total: 1250,
    items: [
      {
        id: "cali_01KB2Z7A1B2C3D4E5F6G7H8J9K",
        title: "Standard",
        variant_id: "variant_01KB2Z5M6N7P8Q9R0S1T2V3W4X",
        product_handle: "sabai-basket",
        product_title: "Sabai basket with lid",
        quantity: 1,
        unit_price: 1250,
        total: 1250,
      },
    ],
    ...over,
  },
})

beforeEach(() => {
  vi.clearAllMocks()
  cookie.mockResolvedValue(CART_ID)
  store.mockResolvedValue(cart())
})

describe("readBag", () => {
  it("costs no backend read for a shopper without the cookie", async () => {
    cookie.mockResolvedValue(null)
    expect(await readBag()).toBeNull()
    expect(store).not.toHaveBeenCalled()
  })

  it("reads the cart the cookie names, with the bag's fields", async () => {
    expect(await readBag()).toMatchObject({ id: CART_ID, count: 1, subtotal: 125000 })
    // Nobody is signed in, so the read carries no token.
    const path = `/store/carts/${CART_ID}`
    expect(store).toHaveBeenCalledWith(expect.anything(), path, { fields: CART_FIELDS }, undefined)
  })

  it("carries the signed-in shopper's token, since a cart with a customer answers no other", async () => {
    const token = { authorization: "Bearer jwt" }
    vi.mocked(sessionHeaders).mockResolvedValueOnce(token)

    await readBag()

    const path = `/store/carts/${CART_ID}`
    expect(store).toHaveBeenCalledWith(expect.anything(), path, { fields: CART_FIELDS }, token)
  })

  it("treats a completed cart, and one the backend no longer has, as no bag", async () => {
    store.mockResolvedValue(cart({ completed_at: "2026-10-02T10:00:00Z" }))
    expect(await readBag()).toBeNull()
    store.mockRejectedValue(new FetchError("Not found", "Not Found", 404))
    expect(await readBag()).toBeNull()
  })

  it("throws any other failure, for the page's error boundary", async () => {
    store.mockRejectedValue(new TypeError("fetch failed"))
    await expect(readBag()).rejects.toThrow("fetch failed")
  })
})

describe("readBagOrNone", () => {
  it("answers the bag when it can be read", async () => {
    expect(await readBagOrNone()).toMatchObject({ id: CART_ID })
  })

  it("reads a cart that cannot be read as no bag, logged by a fixed label", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    store.mockRejectedValue(new TypeError("fetch failed"))
    expect(await readBagOrNone()).toBeNull()
    expect(logged).toHaveBeenCalledWith("bag_read_failed", { name: "TypeError" })
    logged.mockRestore()
  })

  it("is no bag, and no failure, once the session is over", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    store.mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await readBagOrNone()).toBeNull()
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })
})

// The store's own case (ADR 0136): Medusa drops a path its route doesn't allow in silence, so a
// cart read asks only for paths of the shared list, which the backend's contract test proves
// Medusa answers. The other reads pick theirs from the list where they are written.
describe("the paths a cart read asks for", () => {
  it("are the shared contract's", () => {
    for (const path of CART_FIELDS.split(",")) {
      expect(STORE_FIELDS.carts).toContain(path)
    }
  })
})

// The store's own (ADR 0194): /bag and /checkout show what the bag comes to today as they open.
describe("readBag as its page opens", () => {
  const path = `/store/carts/${CART_ID}`

  it("has the backend bring the bag to today's prices, and shows the bag that it answers", async () => {
    const token = { authorization: "Bearer jwt" }
    vi.mocked(sessionHeaders).mockResolvedValueOnce(token)
    today.mockResolvedValueOnce(cart({ item_total: 1499 }))

    expect(await readBag("today")).toMatchObject({ id: CART_ID, subtotal: 149900 })
    const asked = [expect.anything(), `${path}/today`, { fields: CART_FIELDS }, token]
    expect(today).toHaveBeenCalledWith(...asked)
    expect(store).not.toHaveBeenCalled()
  })

  it("shows the bag as it stands when the backend fails or is slow, and reports it", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    const slow = new DOMException("The operation timed out.", "TimeoutError")
    for (const error of [new FetchError("An unknown error occurred.", "", 500), slow]) {
      today.mockRejectedValueOnce(error)
      expect(await readBag("today")).toMatchObject({ subtotal: 125000 })
    }
    expect(logged.mock.calls.map(([label]) => label)).toEqual([
      "bag_open_failed",
      "bag_open_failed",
    ])
    expect(store).toHaveBeenCalledTimes(2)
    logged.mockRestore()
  })

  it("is no bag without the cookie, once it is an order, and when it is somebody else's", async () => {
    cookie.mockResolvedValueOnce(null)
    expect(await readBag("today")).toBeNull()
    expect(today).not.toHaveBeenCalled()

    today.mockResolvedValueOnce(cart({ completed_at: "2026-12-24T09:00:00.000Z" }))
    expect(await readBag("today")).toBeNull()

    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    today.mockRejectedValueOnce(new FetchError("Cart not found", "Not Found", 404))
    expect(await readBag("today")).toBeNull()
    expect(store).not.toHaveBeenCalled()
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })

  it("is asked for once and reported nowhere once the session is over, for the page to say so", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    today.mockRejectedValueOnce(new FetchError("Unauthorized", "Unauthorized", 401))
    await expect(readBag("today")).rejects.toMatchObject({ status: 401 })
    expect(store).not.toHaveBeenCalled()
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })

  it("has nothing written for a page that the browser only fetches ahead", async () => {
    for (const purpose of ["prefetch", "prefetch;prerender"]) {
      vi.mocked(headers).mockResolvedValueOnce(new Headers({ "sec-purpose": purpose }) as never)
      expect(await readBag("today")).toMatchObject({ subtotal: 125000 })
    }
    expect(today).not.toHaveBeenCalled()
  })
})
