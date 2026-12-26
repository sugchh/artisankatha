import { ERROR_CODES, customerMessage, type ErrorCode } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { headers } from "next/headers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { readOrderedBagId } from "@/lib/data/bag"
import { readCheckout, readPayments } from "@/lib/data/checkout"
import { readDelivery } from "@/lib/data/delivery"
import { clearCartId, writePayingAttempt } from "@/lib/medusa/cookies"
import { reportFailure } from "@/lib/report"
import { transferBag } from "@/lib/sign-in"

import { startPayment } from "./checkout"

// The store's own: what Pay and Place order answer once both start the bag's payment attempt (ADR
// 0137). Pay answers the hold it started, with its deadline and Razorpay's fields, and every refusal
// of the backend's comes back in the shared words, every field kept: a PIN code nobody serves, a
// pause, a piece another shopper is paying for, a total that moved. The checkout's reads, the bag's
// move to the account and Medusa's calls are stubbed: each case says what the backend answers.

const cart = { update: vi.fn(), addShippingMethod: vi.fn(), retrieve: vi.fn() }
const client = { fetch: vi.fn() }

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ refresh: vi.fn() }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "next-action": "a" })) }))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT;${path}`)
  }),
}))
vi.mock("@/lib/data/checkout", () => ({ readCheckout: vi.fn(), readPayments: vi.fn() }))
vi.mock("@/lib/data/delivery", () => ({ readDelivery: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readBag: vi.fn(), readOrderedBagId: vi.fn(async () => null) }))
vi.mock("@/lib/sign-in", () => ({ transferBag: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({
  clearCartId: vi.fn(),
  readSessionToken: vi.fn(async () => "a-token"),
  writePayingAttempt: vi.fn(),
}))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  clientIpHeaders: vi.fn(async () => ({ "x-ak-client-ip": "10.1.2.3" })),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ store: { cart }, client }) }))

/** A cart's id as Medusa makes one: the request wrapper takes no other into a path. */
const CART_ID = "cart_01JDRYAZQ4H5NB6V2W3X4Y5Z6A"
const ATTEMPT_ID = "pa_01JDRYAZQ4H5NB6V2W3X4Y5Z6B"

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
/** A press of Pay with the total the page showed. */
const PAY = { payment_mode: "razorpay", total: "134900" }

/** The backend's refusal of a request with a shared code, as the SDK hands it on. */
const refusal = (code: ErrorCode) =>
  new FetchError(customerMessage(code), "Refused", ERROR_CODES[code].status)

/** The attempt the backend answers a start of Pay with: ten minutes from 09:02 UTC. */
const attempt = {
  attempt_id: ATTEMPT_ID,
  cart_id: CART_ID,
  provider: "razorpay",
  status: "active",
  end_reason: null,
  expires_at: "2026-10-03T09:02:00.000Z",
  amount_paise: 134_900,
  late: false,
  razorpay: { key_id: "rzp_test_1", order_id: "order_1", amount: 134_900, currency: "INR" },
  order: null,
}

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
  cart.update.mockResolvedValue({ cart: { id: CART_ID } })
  cart.addShippingMethod.mockResolvedValue({ cart: { id: CART_ID, total: 1349 } })
  client.fetch.mockResolvedValue(attempt)
  vi.mocked(readPayments).mockResolvedValue([
    { id: "pp_razorpay_razorpay" },
    { id: "pp_cod_cod" },
  ] as Awaited<ReturnType<typeof readPayments>>)
})

afterEach(() => {
  vi.useRealTimers()
})

describe("startPayment and the payment hold", () => {
  it("starts the attempt with the total the page showed, and answers the hold's deadline and Razorpay's fields", async () => {
    // Nine and a half minutes before the deadline, on the storefront server's clock.
    vi.useFakeTimers({ now: new Date("2026-10-03T08:52:30.000Z"), toFake: ["Date"] })

    expect(await startPayment(null, press(PAY))).toEqual({
      ok: true,
      handoff: {
        key: "rzp_test_1",
        order_id: "order_1",
        amount: 134_900,
        currency: "INR",
        prefill: { name: "Asha Sen", email: "asha@example.com", contact: "+919876543210" },
      },
      attempt: {
        id: ATTEMPT_ID,
        seconds_left: 570,
        hold: "We're holding your pieces until 2:32 pm.",
      },
      fields: ADDRESS,
    })
    // The shopper's own session says whose cart it is, with no cart header (ADR 0098).
    expect(client.fetch).toHaveBeenCalledWith(`/store/carts/${CART_ID}/payment-attempts`, {
      method: "POST",
      body: { provider: "razorpay", total_paise: 134_900 },
      headers: { authorization: "Bearer a-token", "x-ak-client-ip": "10.1.2.3" },
    })
    expect(cart.addShippingMethod).toHaveBeenCalledWith(
      CART_ID,
      { option_id: "so_1" },
      { fields: "id,total" },
      { authorization: "Bearer a-token" }
    )
  })

  // The store's own (ADR 0204): what Sign in reads, should the shopper have to sign in after paying.
  it("keeps the attempt's id in this browser once Pay is accepted, and after no other press", async () => {
    client.fetch.mockResolvedValueOnce({ ...attempt, razorpay: null })
    await startPayment(null, press(PAY))
    client.fetch.mockRejectedValueOnce(refusal("temporarily_reserved"))
    await startPayment(null, press(PAY))
    await startPayment(null, press({ ...PAY, payment_mode: "cod" }))
    expect(writePayingAttempt).not.toHaveBeenCalled()

    expect(await startPayment(null, press(PAY))).toMatchObject({ ok: true })
    expect(vi.mocked(writePayingAttempt).mock.calls).toEqual([[ATTEMPT_ID]])
  })

  it("answers Pay with the backend's refusal of a PIN code nobody serves, every field kept", async () => {
    client.fetch.mockRejectedValue(refusal("unserviceable_pincode"))

    expect(await startPayment(null, press(PAY))).toEqual({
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
  })

  it("answers Pay while ordering is paused with the start's refusal, and opens no window", async () => {
    client.fetch.mockRejectedValue(refusal("ordering_paused"))

    expect(await startPayment(null, press(PAY))).toEqual({
      ok: false,
      code: "ordering_paused",
      message: "Ordering is paused for now. Please check back soon.",
      fields: ADDRESS,
    })
  })

  it("answers a piece another shopper is paying for as the shared words, every field kept", async () => {
    client.fetch.mockRejectedValue(refusal("temporarily_reserved"))

    expect(await startPayment(null, press(PAY))).toEqual({
      ok: false,
      code: "temporarily_reserved",
      message:
        "Someone is paying for the last one right now. If their payment doesn't go through, it's back within 10 minutes.",
      fields: ADDRESS,
    })
  })

  it("says the total the bag comes to now when it moved since the page, naming Pay", async () => {
    client.fetch.mockRejectedValue(refusal("total_changed"))
    cart.retrieve.mockResolvedValue({ cart: { id: CART_ID, total: 1449 } })

    expect(await startPayment(null, press(PAY))).toEqual({
      ok: false,
      code: "total_changed",
      message: "Your total is now ₹1,449. Check it, then press Pay again.",
      fields: ADDRESS,
    })
  })

  // The store's own (ADR 0194): the start itself brings the bag to today's prices.
  it("names the total that the bag comes to after the start, not the one before it, for Place order too", async () => {
    client.fetch.mockRejectedValue(refusal("total_changed"))
    cart.addShippingMethod.mockResolvedValue({ cart: { id: CART_ID, total: 1349 } })
    cart.retrieve.mockResolvedValue({ cart: { id: CART_ID, total: 1449 } })

    expect(await startPayment(null, press({ ...PAY, payment_mode: "cod" }))).toMatchObject({
      code: "total_changed",
      message: "Your total is now ₹1,449. Check it, then press Place order again.",
    })
    expect(cart.retrieve).toHaveBeenCalledWith(
      CART_ID,
      { fields: "id,total" },
      { authorization: "Bearer a-token" }
    )
  })

  it("says that the total has changed without naming one when nobody answers for it", async () => {
    client.fetch.mockRejectedValue(refusal("total_changed"))
    cart.retrieve.mockRejectedValue(new Error("no answer"))

    expect(await startPayment(null, press(PAY))).toMatchObject({
      code: "total_changed",
      message: "Your total has changed. Check it, then place your order again.",
    })
  })

  // The backend says that none of a piece is left. When it only says that the bag asks for too many, the
  // checkout has no number to change, and the bag's page names the piece (ADR 0194).
  it.each([
    [
      "none is left of",
      { reason: "gone" },
      "A piece in your bag is no longer available. Go back to your bag to take it out, then order the rest.",
    ],
    ["too few are left of", undefined, "Your bag has changed. Go back to your bag and check it."],
  ])(
    "sends a bag with a piece that %s back to the bag, and starts nothing, wherever the backend refuses it",
    async (_what, details, message) => {
      const refused = () =>
        new FetchError(customerMessage("insufficient_inventory", details), "Bad Request", 400)
      const back = { ok: false, code: "insufficient_inventory", message, fields: ADDRESS }

      // The bag of a shopper who signed in with it, then the address, then the start, both ways to pay.
      vi.mocked(transferBag).mockRejectedValueOnce(refused())
      expect(await startPayment(null, press(PAY))).toEqual(back)
      expect(cart.update).not.toHaveBeenCalled()
      cart.update.mockRejectedValueOnce(refused())
      expect(await startPayment(null, press(PAY))).toEqual(back)
      expect(client.fetch).not.toHaveBeenCalled()

      for (const payment_mode of ["razorpay", "cod"]) {
        client.fetch.mockRejectedValueOnce(refused())
        expect(await startPayment(null, press({ ...PAY, payment_mode }))).toEqual(back)
      }
    }
  )

  it("holds nothing for a Pay posted before the page's script ran, which has no window to open", async () => {
    vi.mocked(headers).mockResolvedValueOnce(new Headers() as never)

    expect(await startPayment(null, press(PAY))).toMatchObject({
      ok: false,
      code: "window_needed",
      fields: ADDRESS,
    })
    expect(client.fetch).not.toHaveBeenCalled()
  })

  // Nobody asks the store after it, so it doesn't say that nothing is ordered (ADR 0203).
  it("says of that Pay only that its window didn't open", async () => {
    vi.mocked(headers).mockResolvedValueOnce(new Headers() as never)
    expect(await startPayment(null, press(PAY))).toMatchObject({
      message: "The payment window didn't open. Try again, or choose cash on delivery.",
    })
  })

  it("opens the order that Razorpay's webhook made before this press", async () => {
    client.fetch.mockResolvedValue({ ...attempt, status: "converted", order: { id: "order_9" } })

    await expect(startPayment(null, press(PAY))).rejects.toThrow(
      "NEXT_REDIRECT;/order/confirmed/order_9"
    )
  })

  // The store's own (ADR 0196): the payment is there, and no order is made of it yet.
  it("goes to the payment-confirming page for a bag that is paid for already, at Pay and at Place order", async () => {
    client.fetch.mockResolvedValue({ ...attempt, razorpay: null, paid: true })

    for (const payment_mode of ["razorpay", "cod"]) {
      await expect(startPayment(null, press({ ...PAY, payment_mode }))).rejects.toThrow(
        `NEXT_REDIRECT;/order/confirmed/pending?attempt=${ATTEMPT_ID}`
      )
    }
    // The bag stays this browser's until that page has the order.
    expect(clearCartId).not.toHaveBeenCalled()
    expect(reportFailure).not.toHaveBeenCalled()
  })

  describe("of a bag that the checkout's read finds paid for", () => {
    const CONFIRM = `/store/payment-attempts/${ATTEMPT_ID}/confirm`
    const settling = { ...attempt, status: "settling", razorpay: null }

    beforeEach(async () => {
      const read = await vi.mocked(readCheckout)()
      vi.mocked(readCheckout).mockResolvedValue({ ...read!, paidAttempt: ATTEMPT_ID })
    })

    it("opens the order before it writes anything to the bag, whatever was typed, at Pay and at Place order", async () => {
      client.fetch.mockResolvedValue({ ...settling, status: "converted", order: { id: "order_9" } })

      for (const payment_mode of ["razorpay", "cod"]) {
        await expect(
          startPayment(null, press({ ...PAY, payment_mode, postal_code: "", address_id: "gone" }))
        ).rejects.toThrow("NEXT_REDIRECT;/order/confirmed/order_9")
      }
      // Settled as the window's confirm settles it, with nothing that a browser signed.
      expect(client.fetch.mock.calls.map(([path, { body }]) => [path, body])).toEqual([
        [CONFIRM, {}],
        [CONFIRM, {}],
      ])
      expect(transferBag).not.toHaveBeenCalled()
      expect(cart.update).not.toHaveBeenCalled()
      expect(cart.addShippingMethod).not.toHaveBeenCalled()
    })

    it("goes to the payment-confirming page while there is no order yet, or nobody can say", async () => {
      client.fetch.mockResolvedValueOnce(settling)
      client.fetch.mockRejectedValueOnce(new Error("no answer"))

      for (let presses = 0; presses < 2; presses += 1) {
        await expect(startPayment(null, press(PAY))).rejects.toThrow(
          `NEXT_REDIRECT;/order/confirmed/pending?attempt=${ATTEMPT_ID}`
        )
      }
      expect(cart.update).not.toHaveBeenCalled()
      expect(clearCartId).not.toHaveBeenCalled()
    })

    it("starts afresh with what was typed once the payment goes back, since the bag changed after it", async () => {
      const refunded = { ...settling, status: "refund_pending", refund_reason: "bag_changed" }
      client.fetch.mockResolvedValueOnce(refunded)

      expect(await startPayment(null, press(PAY))).toMatchObject({ ok: true, fields: ADDRESS })
      expect(cart.update).toHaveBeenCalledTimes(1)
      expect(client.fetch).toHaveBeenLastCalledWith(
        `/store/carts/${CART_ID}/payment-attempts`,
        expect.anything()
      )
    })
  })

  // The store's own (ADR 0203): a tab that stayed open on the checkout while another one ordered its bag. The
  // cookie names the bag of now, and the form the bag that its page was drawn from.
  describe("on a page that was drawn from another bag than the cookie names now", () => {
    const OLDER = "cart_01JDRYAZQ4H5NB6V2W3X4Y5Z7A"
    const ORDER = `/store/carts/${OLDER}/order`
    const OLD_FORM = { ...PAY, bag: OLDER }
    const CHANGED = "Your bag has changed. Go back to your bag and check it."
    const calls = () => client.fetch.mock.calls.map(([path]) => path)

    /** The browser's cookie names no bag any more, since another tab opened its order. */
    const noBag = async () => {
      const read = await vi.mocked(readCheckout)()
      vi.mocked(readCheckout).mockResolvedValue({ ...read!, bag: null })
    }
    /** No bag was written to, or paid for. */
    const expectNothingStarted = () => {
      expect(transferBag).not.toHaveBeenCalled()
      expect(cart.update).not.toHaveBeenCalled()
      expect(calls().filter((path) => path.endsWith("/payment-attempts"))).toEqual([])
    }

    it("opens the order of the page's own bag, beside a newer bag and without one, at Pay and at Place order", async () => {
      client.fetch.mockResolvedValue({ order: { id: "order_7" } })
      const pressBoth = async () => {
        for (const payment_mode of ["razorpay", "cod"]) {
          await expect(
            startPayment(null, press({ ...OLD_FORM, payment_mode, postal_code: "" }))
          ).rejects.toThrow("NEXT_REDIRECT;/order/confirmed/order_7")
        }
      }
      await pressBoth()
      await noBag()
      await pressBoth()
      expect(calls()).toEqual([ORDER, ORDER, ORDER, ORDER])
      expect(client.fetch).toHaveBeenLastCalledWith(
        ORDER,
        expect.objectContaining({ headers: { authorization: "Bearer a-token" } })
      )
      // Only the cookie of the bag that is the order goes.
      expect(vi.mocked(clearCartId).mock.calls).toEqual([[OLDER], [OLDER], [OLDER], [OLDER]])
      expectNothingStarted()
    })

    it("settles a payment that is there for the page's own bag, and goes where that is confirmed", async () => {
      const paid_attempt = { ...attempt, cart_id: OLDER, razorpay: null, paid: true }
      client.fetch
        .mockResolvedValueOnce({ order: null, paid_attempt })
        .mockResolvedValueOnce({ ...attempt, cart_id: OLDER, status: "settling", razorpay: null })

      await expect(startPayment(null, press(OLD_FORM))).rejects.toThrow(
        `NEXT_REDIRECT;/order/confirmed/pending?attempt=${ATTEMPT_ID}`
      )
      expect(calls()).toEqual([ORDER, `/store/payment-attempts/${ATTEMPT_ID}/confirm`])
      expectNothingStarted()
    })

    // Another shopper's bag answers as one that doesn't exist does, so the store has one answer for both.
    it("says that the bag has changed when its own bag is no order, isn't the shopper's or never was a bag, and pays for neither", async () => {
      const notFound = new FetchError(`Cart with id '${OLDER}' not found`, "Not Found", 404)
      client.fetch.mockResolvedValueOnce({ order: null }).mockRejectedValueOnce(notFound)
      for (const bag of [OLDER, OLDER, "../orders", " "]) {
        expect(await startPayment(null, press({ ...OLD_FORM, bag }))).toEqual({
          ok: false,
          code: "bag_changed",
          message: CHANGED,
          fields: ADDRESS,
        })
      }
      // Only what can be a bag's id is asked about.
      expect(calls()).toEqual([ORDER, ORDER])
      expect(clearCartId).not.toHaveBeenCalled()
      expectNothingStarted()
    })

    it("goes to the bag's page when there is no bag any more, and its own became nothing", async () => {
      await noBag()
      client.fetch.mockResolvedValue({ order: null })
      await expect(startPayment(null, press(OLD_FORM))).rejects.toThrow("NEXT_REDIRECT;/bag")
      expectNothingStarted()
    })

    it("leaves a press to the error page while nobody can say what became of its bag", async () => {
      const away = new FetchError("Service Unavailable", "Service Unavailable", 503)
      client.fetch.mockRejectedValue(away)
      await expect(startPayment(null, press(OLD_FORM))).rejects.toBe(away)
      expectNothingStarted()
    })

    it("asks no start for the bag that the cookie names, though that one is an order by now", async () => {
      await noBag()
      vi.mocked(readOrderedBagId).mockResolvedValue(CART_ID)
      client.fetch.mockResolvedValueOnce({ order: null })
      await expect(startPayment(null, press(OLD_FORM))).rejects.toThrow("NEXT_REDIRECT;/bag")

      const away = new FetchError("Service Unavailable", "Service Unavailable", 503)
      client.fetch.mockRejectedValueOnce(away)
      await expect(startPayment(null, press(OLD_FORM))).rejects.toBe(away)
      vi.mocked(readOrderedBagId).mockResolvedValue(null)
      expect(calls()).toEqual([ORDER, ORDER])
      expectNothingStarted()
    })

    it("asks again while something has the page's bag, and opens the order that came of it", async () => {
      const busy = new FetchError("The request conflicted with another request.", "Conflict", 409)
      client.fetch.mockRejectedValueOnce(busy).mockResolvedValueOnce({ order: { id: "order_7" } })
      await expect(startPayment(null, press(OLD_FORM))).rejects.toThrow(
        "NEXT_REDIRECT;/order/confirmed/order_7"
      )
      expect(calls()).toEqual([ORDER, ORDER])
      expectNothingStarted()
    })

    it("asks nothing about a page of the bag that the cookie still names", async () => {
      expect(await startPayment(null, press({ ...PAY, bag: CART_ID }))).toMatchObject({ ok: true })
      expect(calls()).toEqual([`/store/carts/${CART_ID}/payment-attempts`])
    })
  })

  it("answers a payment start that fails, as a wrong courier password makes it, as a payment to try again, every field kept", async () => {
    client.fetch.mockRejectedValue(
      new FetchError("An unknown error occurred.", "Internal Server Error", 500)
    )

    expect(await startPayment(null, press(PAY))).toEqual({
      ok: false,
      code: "payment_failed",
      message: "We couldn't start the payment just now. Try again in a moment.",
      fields: ADDRESS,
    })
  })

  // The store's own (ADR 0195). The backend's refusal comes with no time in it, so the press asks.
  it("says from when an account at a day's limit can pay online again, every field kept", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-23T12:50:00.000Z"), toFake: ["Date"] })
    const closed = { reason: "unpaid_limit", opens_at: "2026-12-24T03:30:00.000Z" }
    client.fetch.mockRejectedValueOnce(refusal("unpaid_limit")).mockResolvedValueOnce({ closed })

    expect(await startPayment(null, press(PAY))).toEqual({
      ok: false,
      code: "unpaid_limit",
      message:
        "We can hold pieces for you 6 times a day while you pay. You can pay online again from 9 am tomorrow.",
      fields: ADDRESS,
    })
    expect(client.fetch).toHaveBeenLastCalledWith(
      "/store/customers/me/online-payment",
      expect.objectContaining({ headers: { authorization: "Bearer a-token" } })
    )
  })

  it("says the limit without its time when nobody answers for it, and tells a hold's own limit from it", async () => {
    client.fetch
      .mockRejectedValueOnce(refusal("payments_back_limit"))
      .mockRejectedValueOnce(new Error("no answer"))
    expect(await startPayment(null, press(PAY))).toMatchObject({
      code: "payments_back_limit",
      message:
        "We've sent 3 payments back to you in the last day. You can pay online again once the first of those is a day old.",
    })

    client.fetch.mockRejectedValueOnce(refusal("rate_limited"))
    expect(await startPayment(null, press(PAY))).toMatchObject({
      code: "rate_limited",
      message: "That's a lot of tries. Wait up to 10 minutes, then try again.",
    })
  })

  // The owner's words of 24 December 2026, for the pause after three unpaid holds in an hour.
  describe("while paying online pauses after three holds in an hour", () => {
    const paused = { reason: "holds_an_hour", opens_at: "2026-12-23T14:35:00.000Z" }
    const PIN = "/store/pincodes/794001"
    const pinAnswer = (cod_available: boolean) => ({
      ...{ state_code: "in-ml", state_name: "Meghalaya", district_suggestion: "West Garo Hills" },
      ...{ serviceable: true, cod_available, promise: null },
      cod_reason: cod_available ? null : "cod_unavailable_at_pincode",
    })
    /** Pay pressed, refused, and what the store answers of the pause and of cash at the PIN code. */
    const refusedFor = async (
      closed: Readonly<{ reason: string; opens_at: string }> | null,
      cash: boolean | "unread",
      error = new FetchError(
        customerMessage("rate_limited", { reason: "holds_an_hour" }),
        "Too Many Requests",
        429
      )
    ) => {
      vi.useFakeTimers({ now: new Date("2026-12-23T13:58:00.000Z"), toFake: ["Date"] })
      client.fetch.mockImplementation(async (path: string) => {
        if (path.endsWith("/payment-attempts")) throw error
        if (path.endsWith("/online-payment") && closed) return { closed: null, press: closed }
        if (path === PIN && cash !== "unread") return pinAnswer(cash)
        throw new Error("no answer")
      })
      return startPayment(null, press(PAY))
    }

    it("says from when, and offers cash on delivery where the bag can have it now", async () => {
      expect(await refusedFor(paused, true)).toEqual({
        ok: false,
        code: "rate_limited",
        message:
          "We can hold pieces for you 3 times an hour while you pay. You can pay online again from 8:05 pm, or choose cash on delivery now.",
        fields: ADDRESS,
      })
      // Of this bag, at the PIN code that was typed.
      expect(client.fetch).toHaveBeenCalledWith(
        PIN,
        expect.objectContaining({ query: { mode: "prepaid", cart_id: CART_ID } })
      )
    })

    it("ends after the time where cash isn't offered for the bag, isn't one of the store's ways to pay, or nobody can say", async () => {
      const without =
        "We can hold pieces for you 3 times an hour while you pay. You can pay online again from 8:05 pm."
      expect(await refusedFor(paused, false)).toMatchObject({ message: without })
      expect(await refusedFor(paused, "unread")).toMatchObject({ message: without })
      vi.mocked(readPayments).mockResolvedValue([{ id: "pp_razorpay_razorpay" }] as Awaited<
        ReturnType<typeof readPayments>
      >)
      expect(await refusedFor(paused, true)).toMatchObject({ message: without })
    })

    it("says a day's limit in its own words when that one ends later, and the pause when it does", async () => {
      const day = { reason: "unpaid_limit", opens_at: "2026-12-24T03:30:00.000Z" }
      expect(await refusedFor(day, true)).toMatchObject({
        message:
          "We can hold pieces for you 6 times a day while you pay. You can pay online again from 9 am tomorrow.",
      })
      expect(await refusedFor(paused, true, refusal("unpaid_limit"))).toMatchObject({
        message: expect.stringMatching(
          /^We can hold pieces for you 3 times an hour .+ delivery now\.$/
        ),
      })
    })

    it("names no time when nobody answers for it", async () => {
      expect(await refusedFor(null, true)).toMatchObject({
        code: "rate_limited",
        message: "We can hold pieces for you 3 times an hour while you pay.",
      })
    })
  })

  // The owner's words of 25 December 2026 (ADR 0204). The refusal comes with no time in it, as a limit's.
  it("names a payment that is open for another bag, with the time its hold ends, at Pay and at Place order", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-25T14:28:00.000Z"), toFake: ["Date"] })
    const open = new FetchError(
      customerMessage("rate_limited", { reason: "payment_open" }),
      "Too Many Requests",
      429
    )
    const open_payment = { ends_at: "2026-12-25T14:34:12.000Z" }

    for (const payment_mode of ["razorpay", "cod"]) {
      client.fetch
        .mockRejectedValueOnce(open)
        .mockResolvedValueOnce({ closed: null, press: null, open_payment })
      expect(await startPayment(null, press({ ...PAY, payment_mode }))).toEqual({
        ok: false,
        code: "rate_limited",
        message: "You have another payment open. Finish it, or try again after 8:05 pm.",
        fields: ADDRESS,
      })
      expect(client.fetch).toHaveBeenLastCalledWith(
        "/store/customers/me/online-payment",
        expect.objectContaining({ headers: { authorization: "Bearer a-token" } })
      )
    }

    // The hold ended meanwhile, or nobody can say.
    const unsaid = "You have another payment open. Finish it, or try again in 10 minutes."
    client.fetch
      .mockRejectedValueOnce(open)
      .mockResolvedValueOnce({ closed: null, press: null, open_payment: null })
    expect(await startPayment(null, press(PAY))).toMatchObject({ message: unsaid })
    client.fetch.mockRejectedValueOnce(open).mockRejectedValueOnce(new Error("no answer"))
    expect(await startPayment(null, press(PAY))).toMatchObject({ message: unsaid })
  })

  it("answers too many pieces, and too many cash orders on their way, in the shared words", async () => {
    client.fetch.mockRejectedValueOnce(refusal("too_many_pieces"))
    expect(await startPayment(null, press(PAY))).toMatchObject({
      code: "too_many_pieces",
      message: customerMessage("too_many_pieces"),
    })
    client.fetch.mockRejectedValueOnce(refusal("cash_orders_open"))
    expect(await startPayment(null, press({ ...PAY, payment_mode: "cod" }))).toMatchObject({
      code: "cash_orders_open",
      message: customerMessage("cash_orders_open"),
    })
  })

  it("never sends a refused cash order to pay online while that is closed too, and says when it opens", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-23T12:50:00.000Z"), toFake: ["Date"] })
    const closed = { reason: "unpaid_limit", opens_at: "2026-12-23T14:35:00.000Z" }
    const cash = press({ ...PAY, payment_mode: "cod" })
    const opens =
      "We can hold pieces for you 6 times a day while you pay. You can pay online again from 8:05 pm."
    const refusedAs = async (code: ErrorCode) => {
      client.fetch.mockRejectedValueOnce(refusal(code)).mockResolvedValueOnce({ closed })
      return startPayment(null, cash)
    }

    expect(await refusedAs("cash_orders_open")).toMatchObject({
      code: "cash_orders_open",
      message: `Up to 3 cash on delivery orders can be on their way to one account or mobile number. ${opens}`,
    })
    expect(await refusedAs("cod_unavailable_at_pincode")).toMatchObject({ message: opens })
    // The number is the shopper's to put right, and its words send nobody anywhere.
    client.fetch.mockReset().mockRejectedValueOnce(refusal("phone_invalid"))
    expect(await startPayment(null, cash)).toMatchObject({
      message: customerMessage("phone_invalid"),
    })
    expect(client.fetch).toHaveBeenCalledTimes(1)
  })

  it("says a refused cash order's reason alone while a payment is open, which paying online may be refused for", async () => {
    const pause = { reason: "holds_an_hour", opens_at: "2026-12-25T14:35:00.000Z" }
    const open_payment = { ends_at: "2026-12-25T14:28:00.000Z" }
    client.fetch
      .mockRejectedValueOnce(refusal("cash_orders_open"))
      .mockResolvedValueOnce({ closed: null, press: pause, open_payment })

    expect(await startPayment(null, press({ ...PAY, payment_mode: "cod" }))).toMatchObject({
      code: "cash_orders_open",
      message:
        "Up to 3 cash on delivery orders can be on their way to one account or mobile number.",
    })
  })

  // The store's own (ADR 0100): Medusa changes no bag that is an order, so a press whose twin placed it
  // meanwhile was refused on its way to the start, which would have answered the order.
  describe("of a bag that another press ordered", () => {
    const CASH = { payment_mode: "cod", total: "134900", turnstile_token: "a-token" }
    const ordered = new FetchError(`Cart ${CART_ID} is already completed.`, "Bad Request", 400)
    const placed = { ...attempt, provider: "cod", status: "converted", razorpay: null }

    beforeEach(() => {
      vi.mocked(readOrderedBagId).mockResolvedValue(CART_ID)
      client.fetch.mockResolvedValue({ ...placed, order: { id: "order_1" } })
    })
    afterEach(() => {
      vi.mocked(readOrderedBagId).mockResolvedValue(null)
      vi.mocked(transferBag).mockResolvedValue(undefined)
    })

    it("opens the order, wherever the press had got to", async () => {
      for (const write of [vi.mocked(transferBag), cart.update, cart.addShippingMethod]) {
        write.mockRejectedValueOnce(ordered)
        await expect(startPayment(null, press(CASH))).rejects.toThrow(
          "NEXT_REDIRECT;/order/confirmed/order_1"
        )
      }
      // The press itself again: its way to pay, its total and its token.
      expect(client.fetch).toHaveBeenCalledTimes(3)
      expect(client.fetch).toHaveBeenLastCalledWith(
        `/store/carts/${CART_ID}/payment-attempts`,
        expect.objectContaining({
          body: { provider: "cod", total_paise: 134_900 },
          headers: expect.objectContaining({ "x-turnstile-token": "a-token" }),
        })
      )
    })

    it("opens the order when the bag was one before the press read it", async () => {
      const read = await vi.mocked(readCheckout)()
      vi.mocked(readCheckout).mockResolvedValueOnce({ ...read!, bag: null })

      await expect(startPayment(null, press(CASH))).rejects.toThrow(
        "NEXT_REDIRECT;/order/confirmed/order_1"
      )
      expect(cart.update).not.toHaveBeenCalled()
    })

    it("waits while another press has the bag, for 15 seconds or eight tries at the most, and then goes on", async () => {
      vi.mocked(readOrderedBagId).mockResolvedValue(null)
      const busy = new FetchError("The request conflicted with another request.", "Conflict", 409)
      cart.update.mockRejectedValueOnce(busy).mockRejectedValueOnce(busy)
      await expect(startPayment(null, press(CASH))).rejects.toThrow(
        "NEXT_REDIRECT;/order/confirmed/order_1"
      )
      expect(cart.update).toHaveBeenCalledTimes(3)

      cart.update.mockClear().mockRejectedValue(busy)
      await expect(startPayment(null, press(CASH))).rejects.toBe(busy)
      expect(cart.update).toHaveBeenCalledTimes(8)

      vi.useFakeTimers({ now: new Date("2026-10-03T08:52:30.000Z"), toFake: ["Date"] })
      cart.update.mockClear().mockImplementation(async () => {
        vi.setSystemTime(Date.now() + 6_000)
        throw busy
      })
      await expect(startPayment(null, press(CASH))).rejects.toBe(busy)
      expect(cart.update).toHaveBeenCalledTimes(3)
      expect(client.fetch).toHaveBeenCalledTimes(1)
    })

    it("leaves a press that got no answer to the error page, and asks for no order of a bag that is still open", async () => {
      const away = new FetchError("Service Unavailable", "Service Unavailable", 503)
      vi.mocked(readOrderedBagId).mockResolvedValue(null)
      cart.update.mockRejectedValueOnce(away)
      await expect(startPayment(null, press(CASH))).rejects.toBe(away)

      vi.mocked(readOrderedBagId).mockRejectedValue(new TypeError("fetch failed"))
      cart.update.mockRejectedValueOnce(away)
      await expect(startPayment(null, press(CASH))).rejects.toBe(away)
      expect(client.fetch).not.toHaveBeenCalled()
    })
  })
})

// The store's own (ADR 0215): the account was closed, or its password saved, as the shopper pressed Pay.
describe("a press whose session ends on its way", () => {
  it("goes to Sign in and back to the checkout, wherever Medusa refuses it", async () => {
    const ended = () => new FetchError("Unauthorized", "Unauthorized", 401)
    const refused = [
      () => vi.mocked(transferBag).mockRejectedValueOnce(ended()),
      () => cart.update.mockRejectedValueOnce(ended()),
      () => cart.addShippingMethod.mockRejectedValueOnce(ended()),
      () => client.fetch.mockRejectedValueOnce(ended()),
    ]
    for (const refuse of refused) {
      refuse()
      await expect(startPayment(null, press(PAY))).rejects.toThrow("/login?next=%2Fcheckout")
    }
  })
})
