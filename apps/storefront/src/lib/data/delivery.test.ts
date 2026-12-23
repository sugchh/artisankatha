import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { orderTotal } from "@/lib/delivery"
import { readCartId } from "@/lib/medusa/cookies"
import { readStore } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

import { deliveryOf, readDelivery } from "./delivery"

// The store's own (ADR 0173): what delivering a bag costs is what Medusa's own total of the bag adds
// to its pieces, a discount on the delivery included, never the price that the way to deliver has
// before it. Medusa counts a delivery that the bag holds, so a bag without one is given it. The Store
// API and the cookie are stubbed.

const cart = { addShippingMethod: vi.fn() }

vi.mock("server-only", () => ({}))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/data/session", () => ({
  sessionHeaders: vi.fn(async () => ({ authorization: "Bearer jwt" })),
}))
vi.mock("@/lib/medusa/cookies", () => ({ readCartId: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ store: { cart } }) }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))

const store = vi.mocked(readStore)
const BAG = "cart_01KB2Z6X4Q8MJ3T5V7W9Y0A1C2"
const AS = { authorization: "Bearer jwt" }

/** A bag as Medusa answers it, in rupees: its pieces' sum, its total, and the delivery it holds. */
type Held = Readonly<{
  item_total: number
  total: number
  shipping_methods: readonly Readonly<{ shipping_option_id: string; amount: number }>[]
  payment_collection?: Readonly<{ payment_sessions: readonly Readonly<{ id: string }>[] }>
}>

const HELD: Held = {
  item_total: 649,
  total: 748,
  shipping_methods: [{ shipping_option_id: "so_1", amount: 99 }],
}

/** Medusa as it stands: its one way to deliver at this price, and the bag. */
function medusaHas(bag: Held, price = 99) {
  store.mockImplementation(async (_schema, path) =>
    path === "/store/shipping-options"
      ? { shipping_options: [{ id: "so_1", name: "Standard delivery", amount: price, prices: [] }] }
      : { cart: bag }
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readCartId).mockResolvedValue(BAG)
})

describe("what delivering a bag costs", () => {
  it("is what the bag's own total adds to its pieces", async () => {
    medusaHas(HELD)

    expect(await readDelivery()).toEqual({
      id: "so_1",
      name: "Standard delivery",
      fee: 9_900,
      freeFrom: null,
    })
    expect(cart.addShippingMethod).not.toHaveBeenCalled()
  })

  it("has the discount on it, so a promotion for free delivery reads as free", async () => {
    medusaHas({ ...HELD, total: 649 })

    expect(await deliveryOf(BAG)).toMatchObject({ fee: 0 })
  })

  it("makes the pieces and the delivery add up to the bag's total, half paise and all", async () => {
    // 12.5% off a piece of ₹999, and 12.5% off its delivery: 874.125 and 86.625 come to 960.75.
    medusaHas({ ...HELD, item_total: 874.125, total: 960.75 })

    const delivery = await deliveryOf(BAG)

    expect(orderTotal(87_413 as never, delivery!.fee)).toBe(96_075)
  })

  it("gives a bag its delivery when it holds none, with the shopper's token, and reads the total it answers", async () => {
    medusaHas({ item_total: 649, total: 649, shipping_methods: [] })
    cart.addShippingMethod.mockResolvedValue({ cart: { ...HELD, total: 698.5 } })

    expect(await deliveryOf(BAG)).toMatchObject({ fee: 4_950 })

    expect(cart.addShippingMethod).toHaveBeenCalledExactlyOnceWith(
      BAG,
      { option_id: "so_1" },
      { fields: expect.stringContaining("shipping_methods.amount") },
      AS
    )
  })

  it("gives it again once the operator, or the pieces, moved its price", async () => {
    // The bag was free to deliver, and a piece less makes it ₹99.
    medusaHas({
      ...HELD,
      total: 649,
      shipping_methods: [{ shipping_option_id: "so_1", amount: 0 }],
    })
    cart.addShippingMethod.mockResolvedValue({ cart: HELD })

    expect(await deliveryOf(BAG)).toMatchObject({ fee: 9_900 })
  })

  it("leaves a bag that is being paid for as it is, though its price moved, since a new total would end the payment", async () => {
    // The operator made delivery ₹120 while Razorpay's window was open, and this is another tab.
    medusaHas({ ...HELD, payment_collection: { payment_sessions: [{ id: "payses_1" }] } }, 120)

    expect(await deliveryOf(BAG)).toMatchObject({ fee: 9_900 })
    expect(cart.addShippingMethod).not.toHaveBeenCalled()
  })

  it("falls back to the price of the way to deliver when the bag can't be given it, and reports it", async () => {
    medusaHas({ item_total: 649, total: 649, shipping_methods: [] })
    const busy = new FetchError("Timed out acquiring lock.", "Conflict", 409)
    cart.addShippingMethod.mockRejectedValue(busy)

    expect(await deliveryOf(BAG)).toMatchObject({ fee: 9_900 })
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("bag_delivery_unwritten", busy)
  })

  it("is nothing while Medusa offers no way to deliver, or no longer has the bag", async () => {
    store.mockImplementation(async (_schema, path) =>
      path === "/store/shipping-options" ? { shipping_options: [] } : { cart: HELD }
    )
    expect(await deliveryOf(BAG)).toBeNull()

    store.mockRejectedValue(new FetchError("Not found", "Not Found", 404))
    expect(await deliveryOf(BAG)).toBeNull()
    expect(cart.addShippingMethod).not.toHaveBeenCalled()
  })
})
