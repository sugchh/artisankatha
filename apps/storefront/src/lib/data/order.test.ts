import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readOrderToken } from "@/lib/medusa/cookies"
import { readStore } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"

import { readOrderInvoice, readOrderViewByToken, readOrderViewFromCookie } from "./order"

// The order view's readers (04 E.2, E.4.8, E.4.9): the order a token names,
// through the order-links route, for the order cookie's token on the pages
// and for the emailed link's token on its exchange; its invoice's PDF
// through the same token; and no read without a cookie.
//
// The old store's lib/data/order.test.ts (ADR 0145). Its changes: the cookie's read is
// readOrderViewFromCookie, since readOrderView reads the account's order by its id (ADR 0101); a
// path is the request wrapper's orderLinkPath, which takes a token's shape alone (ADR 0034), so the
// cases that escaped a "/" into the path read a token as it is, and the store's own case asks
// nothing for a text that isn't a token; and the request wrapper's readStorePdf, as the account's
// invoice uses it (ADR 0140), is the real one, so its PDF read is stubbed at the SDK's fetch, with
// the reads' deadline.

// The server-only guard is empty here, as in the wrapper's own test.
vi.mock("server-only", () => ({}))
vi.mock("@/lib/medusa/cookies", () => ({ readOrderToken: vi.fn(), readSessionToken: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: vi.fn() }))

const token = vi.mocked(readOrderToken)
const store = vi.mocked(readStore)
const file = vi.fn()

const view = {
  display_id: 1042,
  placed_at: "2026-10-03T09:02:00.000Z",
  email: "asha@example.com",
  stage: "placed",
  payment_method: "razorpay",
  items: [
    {
      title: "Kantha stole",
      option: null,
      handle: "kantha-stole",
      quantity: 1,
      unit_paise: 320_000,
      total_paise: 320_000,
      image: null,
      included: [],
    },
  ],
  address: {
    first_name: "Asha",
    last_name: "Sen",
    address_1: "12 Lake Road",
    address_2: "Southern Avenue",
    landmark: null,
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
    phone: "+919876543210",
  },
  totals: { subtotal_paise: 320_000, discount_paise: 0, delivery_paise: 0, total_paise: 320_000 },
  promise: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(medusa).mockReturnValue({ client: { fetch: file } } as never)
})

describe("readOrderViewFromCookie", () => {
  it("costs no backend read without the order cookie", async () => {
    token.mockResolvedValue(undefined)
    expect(await readOrderViewFromCookie()).toBeNull()
    expect(store).not.toHaveBeenCalled()
  })

  it("reads the order the token names, the token as it is in the path", async () => {
    token.mockResolvedValue("body.sig")
    store.mockResolvedValue(view)
    expect(await readOrderViewFromCookie()).toEqual(view)
    expect(store).toHaveBeenCalledWith(expect.anything(), "/store/order-links/body.sig")
  })

  it("reads a token the backend no longer accepts as no order", async () => {
    token.mockResolvedValue("expired.sig")
    store.mockRejectedValue(new FetchError("Not found", "Not Found", 404))
    expect(await readOrderViewFromCookie()).toBeNull()
  })
})

describe("readOrderViewByToken", () => {
  it("reads the order an emailed link's token names, without a cookie", async () => {
    token.mockResolvedValue(undefined)
    store.mockResolvedValue(view)
    expect(await readOrderViewByToken("body.sig")).toEqual(view)
    expect(store).toHaveBeenCalledWith(expect.anything(), "/store/order-links/body.sig")
  })

  it("reads a forged or expired token as no order, and lets any other failure through", async () => {
    store.mockRejectedValueOnce(new FetchError("Not found", "Not Found", 404))
    expect(await readOrderViewByToken("forged.sig")).toBeNull()
    store.mockRejectedValueOnce(new Error("backend down"))
    await expect(readOrderViewByToken("body.sig")).rejects.toThrow("backend down")
  })

  // The store's own (ADR 0034): a text that can't be a token never reaches the backend's path.
  it("asks nothing for a text that isn't a token, and reads it as no order", async () => {
    for (const text of ["body.sig/x", "../../admin", "forged", "a.b.c"]) {
      expect(await readOrderViewByToken(text)).toBeNull()
    }
    expect(store).not.toHaveBeenCalled()
  })
})

describe("readOrderInvoice", () => {
  it("reads the invoice's PDF behind the token, as a file, with the token as it is in the path", async () => {
    const pdf = new Response("%PDF-1.7", { headers: { "content-type": "application/pdf" } })
    file.mockResolvedValue(pdf)
    expect(await readOrderInvoice("body.sig")).toBe(pdf)
    expect(file).toHaveBeenCalledWith("/store/order-links/body.sig/invoice", {
      headers: { accept: "application/pdf" },
      signal: expect.any(AbortSignal),
    })
    expect(pdf.bodyUsed).toBe(false)
  })

  it("reads no invoice for a token the backend refuses, or an order without one yet", async () => {
    file.mockRejectedValue(new FetchError("Not found", "Not Found", 404))
    expect(await readOrderInvoice("body.sig")).toBeNull()
  })

  // The store's own, as the account's invoice read (ADR 0140): a backend that fails throws, and a
  // text that isn't a token asks nothing.
  it("lets a backend that fails, or doesn't answer in time, throw, and asks nothing for a text that isn't a token", async () => {
    const failure = new DOMException("The operation timed out.", "TimeoutError")
    file.mockRejectedValueOnce(failure)
    await expect(readOrderInvoice("body.sig")).rejects.toBe(failure)
    file.mockClear()
    expect(await readOrderInvoice("body.sig/x")).toBeNull()
    expect(file).not.toHaveBeenCalled()
  })
})
