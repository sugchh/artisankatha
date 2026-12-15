import { PincodeResponse, type PincodeDTO } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { product, variant } from "@/lib/catalogue.fixtures"
import { readProduct } from "@/lib/data/pieces"
import { clientIpHeaders, readStore } from "@/lib/medusa/request"

import { checkDelivery } from "./delivery-check"

// The old store's actions/delivery.test.ts whole: what the delivery check sends the PIN code route
// for the page's piece and variant, and the state it answers for each outcome, with the reads and
// the shopper's address stubbed. The piece's read is this store's `readProduct` in data/pieces, and
// `readStore` takes its headers as its fourth argument. The last two cases are the store's own: the
// old action read the piece before its `try`, so a failed read took the shopper to the error page
// and lost the PIN; here it answers as a route that can't, with the PIN kept. And a route that
// answers 500, as a wrong courier password makes it, answers the same way.

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }))
vi.mock("@/lib/data/pieces", () => ({ readProduct: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
  clientIpHeaders: vi.fn(async () => ({ "x-ak-client-ip": "10.1.2.3" })),
}))

const read = vi.mocked(readStore)
const piece = vi.mocked(readProduct)

const served: PincodeDTO = {
  state_code: "in-wb",
  state_name: "West Bengal",
  district_suggestion: "Kolkata",
  serviceable: true,
  cod_available: true,
  cod_reason: null,
  promise: { dispatch_by: "2026-09-30", window_start: "2026-10-01", window_end: "2026-10-02" },
}

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeEach(() => {
  read.mockReset()
  piece.mockReset()
  piece.mockResolvedValue(product({ variants: [variant({ id: "variant_1" })] }))
  vi.mocked(clientIpHeaders).mockClear()
})

describe("checkDelivery", () => {
  it("refuses anything but six digits before any read, naming the field", async () => {
    for (const pincode of ["", "7000", "70002x", "700 029"]) {
      expect(
        await checkDelivery(null, form({ pincode, handle: "kantha-stole", variant: "variant_1" }))
      ).toEqual({
        ok: false,
        code: "invalid_pincode",
        message: "Enter all 6 digits of your PIN code, like 700019.",
        field: "pincode",
        pincode,
      })
    }
    expect(read).not.toHaveBeenCalled()
  })

  it("asks the pincode route for the piece's variant, with the shopper's address, and answers the dated words", async () => {
    read.mockResolvedValue(served)
    const state = await checkDelivery(
      null,
      form({ pincode: " 700029 ", handle: "kantha-stole", variant: "variant_1" })
    )
    expect(piece).toHaveBeenCalledWith("kantha-stole")
    expect(read).toHaveBeenCalledWith(
      PincodeResponse,
      "/store/pincodes/700029",
      { mode: "prepaid", variant_id: ["variant_1"] },
      { "x-ak-client-ip": "10.1.2.3" }
    )
    expect(state).toEqual({
      ok: true,
      pincode: "700029",
      tone: "success",
      message: "Reaches 700029 by Friday 2\u{a0}October. Cash on delivery is available there.",
    })
  })

  it("passes over a variant the piece does not have, and a piece the cache does not hold", async () => {
    read.mockResolvedValue(served)
    await checkDelivery(
      null,
      form({ pincode: "700029", handle: "kantha-stole", variant: "variant_x" })
    )
    expect(read).toHaveBeenLastCalledWith(
      PincodeResponse,
      "/store/pincodes/700029",
      { mode: "prepaid" },
      expect.anything()
    )
    piece.mockResolvedValue(null)
    const state = await checkDelivery(
      null,
      form({ pincode: "700029", handle: "gone", variant: "" })
    )
    expect(read).toHaveBeenLastCalledWith(
      PincodeResponse,
      "/store/pincodes/700029",
      { mode: "prepaid" },
      expect.anything()
    )
    expect(state).toMatchObject({ ok: true, tone: "success" })
  })

  it("says nothing about cash on delivery for a made-to-order piece", async () => {
    piece.mockResolvedValue(
      product({ facts: { stock_nature: "made_to_order", cod_eligible: false } })
    )
    read.mockResolvedValue(served)
    const state = await checkDelivery(
      null,
      form({ pincode: "700029", handle: "kantha-stole", variant: "" })
    )
    expect(state).toMatchObject({
      ok: true,
      message: "Reaches 700029 by Friday 2\u{a0}October.",
    })
  })

  it("answers the refusal for a PIN nobody serves", async () => {
    read.mockResolvedValue({ ...served, serviceable: false, cod_available: false, promise: null })
    expect(await checkDelivery(null, form({ pincode: "794001", handle: "kantha-stole" }))).toEqual({
      ok: true,
      pincode: "794001",
      tone: "danger",
      message: "We can't deliver to 794001 yet. Try another PIN code.",
    })
  })

  it("turns a spent rate limit into the shared copy, and any other failure into a plain retry", async () => {
    read.mockRejectedValue(new FetchError("Too many", "Too Many Requests", 429))
    expect(await checkDelivery(null, form({ pincode: "700029", handle: "kantha-stole" }))).toEqual({
      ok: false,
      code: "rate_limited",
      message: "That's a lot of tries. Wait a moment, then try again.",
      pincode: "700029",
    })
    read.mockRejectedValue(new Error("socket hang up"))
    expect(await checkDelivery(null, form({ pincode: "700029", handle: "kantha-stole" }))).toEqual({
      ok: false,
      code: "lookup_failed",
      message: "We couldn't check delivery just now. Try again in a moment.",
      pincode: "700029",
    })
  })

  it("answers a piece's read that fails as a plain retry, keeping the PIN, and asks the route nothing", async () => {
    piece.mockRejectedValue(new Error("socket hang up"))
    expect(
      await checkDelivery(null, form({ pincode: "700029", handle: "kantha-stole", variant: "" }))
    ).toEqual({
      ok: false,
      code: "lookup_failed",
      message: "We couldn't check delivery just now. Try again in a moment.",
      pincode: "700029",
    })
    expect(read).not.toHaveBeenCalled()
  })

  it("answers a route that fails with a server error as a plain retry, keeping the PIN", async () => {
    read.mockRejectedValue(
      new FetchError("An unknown error occurred.", "Internal Server Error", 500)
    )
    expect(
      await checkDelivery(null, form({ pincode: "700029", handle: "kantha-stole", variant: "" }))
    ).toEqual({
      ok: false,
      code: "lookup_failed",
      message: "We couldn't check delivery just now. Try again in a moment.",
      pincode: "700029",
    })
  })
})
