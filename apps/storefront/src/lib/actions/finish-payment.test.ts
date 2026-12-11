import { RAZORPAY } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readStoredCart } from "@/lib/data/bag"

import { finishPayment } from "./checkout"

// After Razorpay's window: the press that hands Medusa the claim and asks for the order. Razorpay's
// webhook can make the order first (ADR 0103), and these cases say what the press does then. The
// cart's read, the cookies and the SDK are stubbed: each case says what Medusa answers.

const cart = { complete: vi.fn() }
const payment = { updatePaymentSession: vi.fn() }

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ refresh: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT;${path}`)
  }),
}))
vi.mock("@/lib/data/bag", () => ({ readStoredCart: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({
  clearCartId: vi.fn(),
  readSessionToken: vi.fn(async () => "a-token"),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ store: { cart, payment } }) }))

const CLAIM = { razorpay_payment_id: "pay_Test1", razorpay_signature: "a".repeat(64) }
const OPEN_CART = {
  id: "cart_1",
  payment_collection: {
    id: "paycol_1",
    payment_sessions: [{ id: "payses_1", provider_id: RAZORPAY, data: {} }],
  },
}
const refused = (status: number) => new FetchError("Refused", "Refused", status)
const order = { type: "order", order: { id: "order_1" } }

const stored = vi.mocked(readStoredCart)

beforeEach(() => {
  vi.clearAllMocks()
})

describe("finishPayment", () => {
  it("opens the order that Razorpay's webhook made before the press came back", async () => {
    stored.mockResolvedValue({ ...OPEN_CART, completed_at: "2026-12-11T10:00:00.000Z" } as never)
    cart.complete.mockResolvedValue(order)

    await expect(finishPayment(CLAIM)).rejects.toThrow("NEXT_REDIRECT;/order/confirmed/order_1")

    expect(payment.updatePaymentSession).not.toHaveBeenCalled()
    expect(redirect).toHaveBeenCalledWith("/order/confirmed/order_1")
  })

  it("asks for the order when the webhook is making it, though Medusa refuses the claim", async () => {
    stored.mockResolvedValue(OPEN_CART as never)
    payment.updatePaymentSession.mockRejectedValue(refused(400))
    cart.complete.mockResolvedValue(order)

    await expect(finishPayment(CLAIM)).rejects.toThrow("NEXT_REDIRECT;/order/confirmed/order_1")
  })

  it("says the bag changed when Medusa has no such cart", async () => {
    stored.mockResolvedValue(null)

    expect(await finishPayment(CLAIM)).toBe("changed")
    expect(cart.complete).not.toHaveBeenCalled()
  })

  it("asks for no order when the bag changed and Medusa dropped the session", async () => {
    stored.mockResolvedValue({ ...OPEN_CART, payment_collection: null } as never)

    expect(await finishPayment(CLAIM)).toBe("changed")
    expect(cart.complete).not.toHaveBeenCalled()
  })
})
