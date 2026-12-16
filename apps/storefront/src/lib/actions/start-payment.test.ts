import { RAZORPAY, customerMessage, type ErrorCode, type PincodeDTO } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readCheckout } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { readPauseAtPress } from "@/lib/data/storefront"
import { readStore } from "@/lib/medusa/request"

import { startPayment } from "./checkout"

// The store's own: what Pay and Place order answer when the backend refuses the delivery PIN code,
// a refusal the courier's answer brings at each press, also when a payment session stands from an
// earlier press. The checkout's reads, the bag's move to the account and Medusa's calls are
// stubbed: each case says what the backend answers.

const cart = { update: vi.fn(), addShippingMethod: vi.fn(), complete: vi.fn() }
const payment = { initiatePaymentSession: vi.fn() }
const client = { fetch: vi.fn() }

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ refresh: vi.fn() }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "next-action": "a" })) }))
vi.mock("@/lib/data/checkout", () => ({ readCheckout: vi.fn() }))
vi.mock("@/lib/data/delivery", () => ({ readDelivery: vi.fn() }))
vi.mock("@/lib/data/storefront", () => ({ readPauseAtPress: vi.fn(async () => null) }))
vi.mock("@/lib/data/bag", () => ({ readBag: vi.fn(), readStoredCart: vi.fn() }))
vi.mock("@/lib/sign-in", () => ({ transferBag: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({
  clearCartId: vi.fn(),
  readSessionToken: vi.fn(async () => "a-token"),
}))
vi.mock("@/lib/data/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data/session")>()),
  sessionHeaders: vi.fn(async () => ({ authorization: "Bearer a-token" })),
}))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
  clientIpHeaders: vi.fn(async () => ({ "x-ak-client-ip": "10.1.2.3" })),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ store: { cart, payment }, client }) }))

/** A cart's id as Medusa makes one: the request wrapper takes no other into a path. */
const CART_ID = "cart_01JDRYAZQ4H5NB6V2W3X4Y5Z6A"

/** A new address as the form posts it, valid by the shared rule, and the way to pay. */
const ADDRESS = {
  phone: "9876543210",
  first_name: "Asha",
  last_name: "Sen",
  postal_code: "794001",
  city: "Tura",
  province: "in-ml",
  address_1: "4 Hill Road",
  address_2: "Main Bazar",
  landmark: "",
}

const press = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries({ ...ADDRESS, ...fields })) data.set(name, value)
  return data
}

/** The backend's refusal of a request with a shared code, as the SDK hands it on. */
const refusal = (code: ErrorCode) =>
  new FetchError(customerMessage(code), "Unprocessable Entity", 422)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readCheckout).mockResolvedValue({
    customer: {
      id: "cus_1",
      email: "asha@example.com",
      name: "Asha Sen",
      firstName: "Asha",
      lastName: "Sen",
      phone: "9876543210",
    },
    bag: { id: CART_ID, lines: [], count: 1, subtotal: 125_000 },
    address: null,
    saved: [],
  } as never)
  vi.mocked(readDelivery).mockResolvedValue({
    id: "so_1",
    name: "Standard delivery",
    fee: 9_900,
    freeFrom: null,
  } as never)
  cart.update.mockResolvedValue({ cart: { id: CART_ID, payment_collection: null } })
  cart.addShippingMethod.mockResolvedValue({
    cart: { id: CART_ID, total: 1349, payment_collection: { id: "paycol_1" } },
  })
})

describe("startPayment and the delivery PIN code", () => {
  it("answers Pay with the backend's refusal of a PIN code nobody serves, every field kept", async () => {
    payment.initiatePaymentSession.mockRejectedValue(refusal("unserviceable_pincode"))

    expect(await startPayment(null, press({ payment_mode: "razorpay" }))).toEqual({
      ok: false,
      code: "unserviceable_pincode",
      message: "We can't deliver to this PIN code if you pay this way.",
      fields: ADDRESS,
    })
  })

  it("answers Place order with the courier's refusal of cash at the PIN code, every field kept", async () => {
    client.fetch.mockRejectedValue(refusal("cod_unavailable_at_pincode"))

    expect(await startPayment(null, press({ payment_mode: "cod", total: "134900" }))).toEqual({
      ok: false,
      code: "cod_unavailable_at_pincode",
      message: "Cash on delivery isn't available at this PIN code. Please pay online.",
      fields: ADDRESS,
    })
    expect(client.fetch).toHaveBeenCalledWith(
      `/store/carts/${CART_ID}/payment-attempts`,
      expect.objectContaining({ body: { provider: "cod", total_paise: 134_900 } })
    )
    expect(payment.initiatePaymentSession).not.toHaveBeenCalled()
  })

  it("asks the courier again before Pay reopens a payment that stands, and refuses a PIN code nobody serves", async () => {
    // An earlier press to a served PIN code left Razorpay's session standing, unpaid; the address
    // now holds a PIN code no courier serves.
    const standing = {
      id: "payses_1",
      provider_id: RAZORPAY,
      data: { key_id: "rzp_test_1", razorpay_order_id: "order_1", amount: 134_900 },
    }
    cart.update.mockResolvedValue({
      cart: { id: CART_ID, payment_collection: { id: "paycol_1", payment_sessions: [standing] } },
    })
    cart.complete.mockResolvedValue({ type: "cart", cart: { id: CART_ID } })
    const unserved: PincodeDTO = {
      state_code: "in-ml",
      state_name: "Meghalaya",
      district_suggestion: "Tura",
      serviceable: false,
      cod_available: false,
      cod_reason: null,
      promise: null,
    }
    vi.mocked(readStore).mockResolvedValue(unserved)

    expect(await startPayment(null, press({ payment_mode: "razorpay" }))).toEqual({
      ok: false,
      code: "unserviceable_pincode",
      message: "We can't deliver to this PIN code if you pay this way.",
      fields: ADDRESS,
    })
    expect(readStore).toHaveBeenCalledWith(
      expect.anything(),
      "/store/pincodes/794001",
      { mode: "prepaid", cart_id: CART_ID },
      { "x-ak-client-ip": "10.1.2.3", authorization: "Bearer a-token" }
    )
    expect(payment.initiatePaymentSession).not.toHaveBeenCalled()
  })

  it("refuses to reopen a payment that stands while ordering is paused, and asks Razorpay for nothing", async () => {
    // The shopper closed Razorpay's window unpaid, then the operator paused ordering in Admin.
    const standing = {
      id: "payses_1",
      provider_id: RAZORPAY,
      data: { key_id: "rzp_test_1", razorpay_order_id: "order_1", amount: 134_900 },
    }
    cart.update.mockResolvedValue({
      cart: { id: CART_ID, payment_collection: { id: "paycol_1", payment_sessions: [standing] } },
    })
    cart.complete.mockResolvedValue({ type: "cart", cart: { id: CART_ID } })
    vi.mocked(readPauseAtPress).mockResolvedValueOnce("Checkout is paused for now.")

    expect(await startPayment(null, press({ payment_mode: "razorpay" }))).toEqual({
      ok: false,
      code: "ordering_paused",
      message: "Ordering is paused for now. Please check back soon.",
      fields: ADDRESS,
    })
    // A payment already made on the session still becomes its order.
    expect(cart.complete).toHaveBeenCalled()
    expect(payment.initiatePaymentSession).not.toHaveBeenCalled()
  })

  it("refuses to reopen a payment that stands when the pause can't be read, so the press can be tried again", async () => {
    const standing = {
      id: "payses_1",
      provider_id: RAZORPAY,
      data: { key_id: "rzp_test_1", razorpay_order_id: "order_1", amount: 134_900 },
    }
    cart.update.mockResolvedValue({
      cart: { id: CART_ID, payment_collection: { id: "paycol_1", payment_sessions: [standing] } },
    })
    cart.complete.mockResolvedValue({ type: "cart", cart: { id: CART_ID } })
    vi.mocked(readPauseAtPress).mockRejectedValueOnce(new Error("backend down"))

    expect(await startPayment(null, press({ payment_mode: "razorpay" }))).toMatchObject({
      ok: false,
      code: "payment_failed",
      fields: ADDRESS,
    })
    expect(payment.initiatePaymentSession).not.toHaveBeenCalled()
  })

  it("answers a payment start that fails, as a wrong courier password makes it, as a payment to try again, every field kept", async () => {
    payment.initiatePaymentSession.mockRejectedValue(
      new FetchError("An unknown error occurred.", "Internal Server Error", 500)
    )

    expect(await startPayment(null, press({ payment_mode: "razorpay" }))).toEqual({
      ok: false,
      code: "payment_failed",
      message: "We couldn't start the payment just now. Try again in a moment.",
      fields: ADDRESS,
    })
  })
})
