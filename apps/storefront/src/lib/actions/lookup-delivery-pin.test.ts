import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readBag } from "@/lib/data/bag"
import { clearSessionToken } from "@/lib/medusa/cookies"
import { readStore } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

import { lookupDeliveryPin } from "./checkout"

// The old store's actions/checkout.test.ts cases for the checkout's PIN code lookup, with the bag,
// the session and the reads stubbed. A bag that has a customer answers that customer's token
// alone (ADR 0098), so the lookup carries the shopper's token where the old one carried the cart's
// id in a header of its own. The last two cases are the store's own: no bag, and a route that
// answers 500, as a wrong courier password makes it.

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ refresh: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT;${path}`)
  }),
}))
vi.mock("@/lib/data/bag", () => ({ readBag: vi.fn() }))
vi.mock("@/lib/data/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data/session")>()),
  sessionHeaders: vi.fn(async () => ({ authorization: "Bearer a-token" })),
}))
vi.mock("@/lib/medusa/cookies", () => ({ clearSessionToken: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
  clientIpHeaders: vi.fn(async () => ({ "x-ak-client-ip": "10.1.2.3" })),
}))

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeEach(() => {
  vi.mocked(readStore).mockReset()
  vi.mocked(reportFailure).mockClear()
  vi.mocked(readBag).mockResolvedValue({
    id: "cart_1",
    lines: [],
    count: 1,
    subtotal: 125_000,
  } as never)
})

describe("lookupDeliveryPin", () => {
  it("refuses anything but six digits before any read", async () => {
    expect(
      await lookupDeliveryPin(null, form({ postal_code: "7000", provider: "razorpay" }))
    ).toEqual({
      ok: false,
      code: "invalid_pincode",
      message: "Enter all 6 digits of your PIN code, like 700019.",
      pincode: "7000",
    })
    expect(readStore).not.toHaveBeenCalled()
  })

  it("asks the PIN route for this bag and the chosen way of paying, and answers the dates, the place and cash on delivery", async () => {
    vi.mocked(readStore).mockResolvedValue({
      state_code: "in-wb",
      state_name: "West Bengal",
      district_suggestion: "Kolkata",
      serviceable: true,
      cod_available: true,
      cod_reason: null,
      promise: { dispatch_by: "2026-10-05", window_start: "2026-10-07", window_end: "2026-10-11" },
    })
    const state = await lookupDeliveryPin(null, form({ postal_code: "700029", provider: "cod" }))
    expect(readStore).toHaveBeenCalledWith(
      expect.anything(),
      "/store/pincodes/700029",
      { mode: "cod", cart_id: "cart_1" },
      { "x-ak-client-ip": "10.1.2.3", authorization: "Bearer a-token" }
    )
    expect(state).toEqual({
      ok: true,
      pincode: "700029",
      state_code: "in-wb",
      district: "Kolkata",
      serviceable: true,
      delivery: {
        tone: "success",
        text: "We deliver to 700029. Your order leaves by Monday 5 October and reaches you 7 to 11 October.",
        note: "We deliver to 700029.",
      },
      cod: { offered: true, reason: null },
    })
  })

  it("answers the rate limit's copy and a plain failure in plain words", async () => {
    vi.mocked(readStore).mockRejectedValueOnce(new FetchError("Too many", "Too Many Requests", 429))
    expect(
      await lookupDeliveryPin(null, form({ postal_code: "700029", provider: "razorpay" }))
    ).toMatchObject({ ok: false, code: "rate_limited" })
    vi.mocked(readStore).mockRejectedValueOnce(new Error("down"))
    expect(
      await lookupDeliveryPin(null, form({ postal_code: "700029", provider: "razorpay" }))
    ).toMatchObject({ ok: false, code: "lookup_failed" })
  })

  it("says the bag changed, with the PIN code kept, when the shopper has no bag to ask about", async () => {
    vi.mocked(readBag).mockResolvedValue(null)
    expect(
      await lookupDeliveryPin(null, form({ postal_code: "700029", provider: "razorpay" }))
    ).toEqual({
      ok: false,
      code: "bag_changed",
      message: "Your bag has changed. Go back to your bag and check it.",
      pincode: "700029",
    })
    expect(readStore).not.toHaveBeenCalled()
  })

  it("drops a session that is over, and sends its shopper to Sign in and back", async () => {
    const ended = new FetchError("Unauthorized", "Unauthorized", 401)
    const lookUp = () => lookupDeliveryPin(null, form({ postal_code: "700029", provider: "cod" }))
    vi.mocked(readBag).mockRejectedValueOnce(ended)
    await expect(lookUp()).rejects.toThrow("NEXT_REDIRECT;/login?session=ended&next=%2Fcheckout")
    vi.mocked(readStore).mockRejectedValueOnce(ended)
    await expect(lookUp()).rejects.toThrow("NEXT_REDIRECT;/login?session=ended&next=%2Fcheckout")
    expect(clearSessionToken).toHaveBeenCalledTimes(2)
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("answers a route that fails, as a wrong courier password makes it, with the plain retry and the PIN kept", async () => {
    vi.mocked(readStore).mockRejectedValueOnce(
      new FetchError("An unknown error occurred.", "Internal Server Error", 500)
    )
    expect(
      await lookupDeliveryPin(null, form({ postal_code: "700029", provider: "razorpay" }))
    ).toEqual({
      ok: false,
      code: "lookup_failed",
      message: "We couldn't check delivery just now. Try again in a moment.",
      pincode: "700029",
    })
  })
})
