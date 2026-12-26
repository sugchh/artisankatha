import { paise } from "@artisankatha/shared"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CheckoutForm } from "@/components/commerce/checkout-form"
import { readBagFacts, readCheckout } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { readOnlineClosed } from "@/lib/data/online-payment"

import CheckoutPage from "./page"

// What the checkout page hands its form of the ways to pay (ADR 0195): why paying online is closed to
// the shopper, and why the bag can't be ordered at all when cash can't pay for it either.

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("next/link", () => ({ default: () => null }))
vi.mock("@/lib/env", () => ({ env: () => ({ public: { turnstileSiteKey: undefined } }) }))
vi.mock("@/components/commerce/checkout-form", () => ({ CheckoutForm: vi.fn(() => null) }))
vi.mock("@/lib/data/checkout", () => ({
  readBagFacts: vi.fn(),
  readCheckout: vi.fn(),
  readPayments: vi.fn(async () => [{ id: "pp_razorpay_razorpay" }, { id: "pp_cod_cod" }]),
}))
vi.mock("@/lib/data/delivery", () => ({ readDelivery: vi.fn() }))
vi.mock("@/lib/data/online-payment", () => ({ readOnlineClosed: vi.fn() }))
vi.mock("@/lib/data/saved-pin", () => ({ readSavedPinAnswer: vi.fn(async () => null) }))
vi.mock("@/lib/data/storefront", () => ({ readPauseNotice: vi.fn(async () => null) }))

/** The page for a bag of so many pieces that come to so many rupees, all of which take cash. */
async function waysToPay(count: number, rupees: number) {
  vi.mocked(readCheckout).mockResolvedValue({
    customer: { id: "cus_1", email: "asha@example.com", name: "Asha Sen", phone: null },
    bag: { id: "cart_1", lines: [], count, subtotal: paise(rupees * 100) },
    address: null,
    saved: [],
  } as never)
  renderToStaticMarkup(await CheckoutPage())
  const { labels, noOrder, choices } = vi.mocked(CheckoutForm).mock.lastCall![0]
  return { button: labels !== null, noOrder, onlineClosed: choices.onlineClosed }
}

/** What the page handed its form last. */
const handed = () => vi.mocked(CheckoutForm).mock.lastCall![0]

const TWELVE =
  "An order paid online can have up to 10 pieces. Your bag has 12, so take 2 out and order them once this one is placed."
const CLOSED =
  /^We can hold pieces for you 6 times a day while you pay\. You can pay online again from /

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readBagFacts).mockResolvedValue([{ cod_eligible: true }] as never)
  vi.mocked(readDelivery).mockResolvedValue({
    ...{ id: "so_1", name: "Standard delivery", fee: paise(0), freeFrom: null },
  })
  vi.mocked(readOnlineClosed).mockResolvedValue(null)
})

describe("the checkout page's ways to pay", () => {
  it("are both open for an ordinary bag", async () => {
    expect(await waysToPay(2, 1200)).toEqual({ button: true, noOrder: null, onlineClosed: null })
  })

  it("leave cash to a bag of twelve that cash can pay for, and nothing to one that it can't", async () => {
    expect(await waysToPay(12, 3600)).toEqual({
      ...{ button: true, noOrder: null, onlineClosed: TWELVE },
    })
    expect(await waysToPay(12, 6000)).toMatchObject({ button: false, noOrder: TWELVE })
  })

  it("say when an account at a day's limit can pay online again, with cash or without", async () => {
    const opens_at = new Date(Date.now() + 3_600_000).toISOString()
    vi.mocked(readOnlineClosed).mockResolvedValue({ reason: "unpaid_limit", opens_at })

    expect(await waysToPay(1, 1200)).toEqual({
      ...{ button: true, noOrder: null, onlineClosed: expect.stringMatching(CLOSED) },
    })
    expect(await waysToPay(1, 6000)).toMatchObject({
      button: false,
      noOrder: expect.stringMatching(CLOSED),
    })
  })

  it("say why cash can't pay for the bag either, beside why paying online is closed (ADR 0204)", async () => {
    const opens_at = new Date(Date.now() + 900_000).toISOString()
    vi.mocked(readOnlineClosed).mockResolvedValue({ reason: "holds_an_hour", opens_at })

    await waysToPay(1, 6000)
    expect(handed()).toMatchObject({
      noOrder: expect.stringMatching(/^We can hold pieces for you 3 times an hour .+ from /),
      noCash: "Cash on delivery is for orders up to ₹5,000.",
    })
    await waysToPay(1, 1200)
    expect(handed()).toMatchObject({ noOrder: null, noCash: null })
  })

  it("close nothing while a payment is open, and don't send cash's shopper to pay online", async () => {
    vi.mocked(readOnlineClosed).mockResolvedValue({ reason: "payment_open" })

    expect(await waysToPay(1, 6000)).toEqual({ button: true, noOrder: null, onlineClosed: null })
    expect(handed()).toMatchObject({
      paymentOpen: true,
      codBeforePin: "Cash on delivery is for orders up to ₹5,000.",
    })
  })
})
