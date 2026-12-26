import { customerMessage, paise, type Paise } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CheckoutForm } from "@/components/commerce/checkout-form"
import { readCheckout, readPayments, type Checkout } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { readOnlineClosed } from "@/lib/data/online-payment"

import CheckoutPage from "./page"

// The store's own (ADR 0194): what the checkout page gives its form to say when promotions leave a bag
// nothing to pay for. The form's own words and ways to pay are checkout-form.test.tsx's. The page's
// reads are stubbed, and the form too, so that a case reads what the page hands it.

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock("@/components/commerce/checkout-form", () => ({ CheckoutForm: vi.fn(() => null) }))
vi.mock("@/lib/data/checkout", () => ({
  readCheckout: vi.fn(),
  readPayments: vi.fn(),
  readBagFacts: vi.fn(async () => []),
}))
vi.mock("@/lib/data/delivery", () => ({ readDelivery: vi.fn() }))
vi.mock("@/lib/data/online-payment", () => ({ readOnlineClosed: vi.fn(async () => null) }))
vi.mock("@/lib/data/saved-pin", () => ({ readSavedPinAnswer: vi.fn(async () => null) }))
vi.mock("@/lib/data/storefront", () => ({ readPauseNotice: vi.fn(async () => null) }))
vi.mock("@/lib/env", () => ({ env: () => ({ public: {} }) }))

/** What the page hands its form for a bag of one piece, or of so many, that comes to these. */
async function formOf(subtotal: Paise, fee: Paise, count = 1) {
  vi.mocked(readCheckout).mockResolvedValue({
    customer: { email: "asha@example.in", first_name: "Asha", last_name: "Das", phone: null },
    bag: { id: "cart_01", count, subtotal, lines: [] },
    address: null,
    saved: [],
  } as unknown as Checkout)
  vi.mocked(readDelivery).mockResolvedValue({
    name: "Standard delivery",
    fee,
  } as Awaited<ReturnType<typeof readDelivery>>)
  renderToStaticMarkup(await CheckoutPage())
  return vi.mocked(CheckoutForm).mock.lastCall![0]
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readOnlineClosed).mockResolvedValue(null)
  vi.mocked(readPayments).mockResolvedValue([
    { id: "pp_razorpay_razorpay" },
    { id: "pp_cod_cod" },
  ] as Awaited<ReturnType<typeof readPayments>>)
})

describe("the checkout of a bag that promotions leave nothing to pay for", () => {
  it.each([
    ["nought", paise(0), paise(0)],
    ["less than ₹1", paise(99), paise(0)],
  ])("offers no way to pay and says why, at %s", async (_what, subtotal, fee) => {
    expect(await formOf(subtotal, fee)).toMatchObject({
      labels: null,
      noOrder: customerMessage("nothing_to_pay"),
    })
  })

  it("says that and not when paying online opens again, which wouldn't help (ADR 0195)", async () => {
    vi.mocked(readOnlineClosed).mockResolvedValue({
      ...{ reason: "unpaid_limit", opens_at: "2026-12-25T03:30:00.000Z" },
    })
    expect(await formOf(paise(0), paise(0), 12)).toMatchObject({
      labels: null,
      noOrder: customerMessage("nothing_to_pay"),
    })
  })

  it("offers them as ever from ₹1, though it is the delivery's alone", async () => {
    expect(await formOf(paise(0), paise(100))).toMatchObject({
      labels: { pay: "Pay ₹1", place: "Place order" },
      noOrder: null,
    })
  })
})

// The store's own (ADR 0203): the browser may hold another bag by the time of a press.
it("has its form carry the bag that the page was drawn from, beside the total that it shows", async () => {
  const { children } = await formOf(paise(125_000), paise(9_900))
  expect(renderToStaticMarkup(children)).toBe(
    '<input type="hidden" name="bag" value="cart_01"/><input type="hidden" name="total" value="134900"/>'
  )
})

describe("the checkout as it opens", () => {
  it("shows today's bag, and reads the delivery once the bag has come to today's prices (ADR 0194)", async () => {
    const order: string[] = []
    const { promise, resolve } = Promise.withResolvers<null>()
    vi.mocked(readCheckout).mockReturnValueOnce(promise)
    vi.mocked(readDelivery).mockImplementationOnce(async () => {
      order.push("delivery")
      return null
    })
    const page = CheckoutPage().catch(() => {})
    await vi.waitFor(() => expect(readPayments).toHaveBeenCalled())
    order.push("bag")
    resolve(null)
    await page

    expect(readCheckout).toHaveBeenCalledWith("today")
    expect(order).toEqual(["bag", "delivery"])
  })
})

it("goes to the check of the session once that is over, though Medusa refuses the delivery's read too", async () => {
  vi.mocked(readCheckout).mockResolvedValueOnce(null)
  vi.mocked(readDelivery).mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
  await expect(CheckoutPage()).rejects.toMatchObject({
    digest: expect.stringContaining(";/login/ended?next=%2Fcheckout;"),
  })
})
