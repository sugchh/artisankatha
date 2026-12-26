import { customerMessage } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { clearCartId, readSessionToken } from "@/lib/medusa/cookies"
import { reportFailure } from "@/lib/report"

import { finishPayment, lookForPayment } from "./checkout"

// After Razorpay's window: the press that confirms the payment through its attempt (ADR 0137). The
// backend settles it into the order on time, or late with the pieces still free; a payment it can't
// honour is refunded (ADR 0138); and Razorpay's webhook can settle it first (ADR 0103), when the
// confirm answers the same order. A payment not confirmed yet is followed on the payment-confirming
// page, which the checkout opens. The cookies and the SDK are stubbed: each case says what the
// backend answers.

const client = { fetch: vi.fn() }

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ refresh: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT;${path}`)
  }),
}))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({
  clearCartId: vi.fn(),
  readSessionToken: vi.fn(async () => "a-token"),
}))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  clientIpHeaders: vi.fn(async () => ({ "x-ak-client-ip": "10.1.2.3" })),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ client }) }))

const ATTEMPT_ID = "pa_01JDRYAZQ4H5NB6V2W3X4Y5Z6B"
const CLAIM = {
  razorpay_order_id: "order_Test1",
  razorpay_payment_id: "pay_Test1",
  razorpay_signature: "a".repeat(64),
}
const attempt = {
  attempt_id: ATTEMPT_ID,
  cart_id: "cart_01JDRYAZQ4H5NB6V2W3X4Y5Z6A",
  provider: "razorpay",
  status: "converted",
  end_reason: null,
  expires_at: "2026-12-11T10:10:00.000Z",
  amount_paise: 134_900,
  late: false,
  razorpay: null,
  order: { id: "order_1" },
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("finishPayment", () => {
  it("confirms the claim through its attempt with the shopper's session, and opens the order", async () => {
    client.fetch.mockResolvedValue(attempt)

    await expect(finishPayment(ATTEMPT_ID, CLAIM)).rejects.toThrow(
      "NEXT_REDIRECT;/order/confirmed/order_1"
    )

    expect(client.fetch).toHaveBeenCalledWith(`/store/payment-attempts/${ATTEMPT_ID}/confirm`, {
      method: "POST",
      body: CLAIM,
      headers: { authorization: "Bearer a-token", "x-ak-client-ip": "10.1.2.3" },
    })
    expect(clearCartId).toHaveBeenCalled()
    expect(redirect).toHaveBeenCalledWith("/order/confirmed/order_1")
  })

  it("opens the order of a payment that came after the deadline while its pieces were still free", async () => {
    client.fetch.mockResolvedValue({ ...attempt, late: true, order: { id: "order_2" } })

    await expect(finishPayment(ATTEMPT_ID, CLAIM)).rejects.toThrow(
      "NEXT_REDIRECT;/order/confirmed/order_2"
    )
  })

  it("says the bag changed when the attempt can't take the payment, and opens no order", async () => {
    for (const ended of [
      { status: "refund_pending", end_reason: null },
      { status: "refund_failed", end_reason: null },
      { status: "refunded", end_reason: null },
      { status: "expired", end_reason: "abandoned" },
    ]) {
      client.fetch.mockResolvedValue({ ...attempt, ...ended, order: null })
      expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("changed")
    }
    expect(redirect).not.toHaveBeenCalled()
  })

  // The store's own (ADR 0190): "Your bag changed" would send a shopper to look for a change that
  // nobody made. The payment-confirming page says that the payment goes back, and the email says why.
  it("leaves a payment that goes back for another reason than the bag to the payment-confirming page", async () => {
    for (const refund_reason of ["unavailable", "order_not_made"]) {
      const refunded = { status: "refund_pending", end_reason: null, refund_reason, order: null }
      client.fetch.mockResolvedValue({ ...attempt, ...refunded })
      expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("unconfirmed")
    }
    const changed = { status: "refund_pending", end_reason: null, refund_reason: "bag_changed" }
    client.fetch.mockResolvedValue({ ...attempt, ...changed, order: null })
    expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("changed")
  })

  // The store's own (ADR 0205): the bag became a cash order in another tab, and didn't change.
  it("leaves a payment whose bag was ordered in cash to the payment-confirming page, as does the ask once its window is closed", async () => {
    const refund_reason = "paid_in_cash_instead"
    const refunded = { ...attempt, status: "refund_pending", refund_reason, order: null }
    client.fetch.mockResolvedValue(refunded)
    expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("unconfirmed")
    await expect(lookForPayment(ATTEMPT_ID)).rejects.toThrow(
      `NEXT_REDIRECT;/order/confirmed/pending?attempt=${ATTEMPT_ID}`
    )
  })

  // The page that waits for a payment reads an attempt by the same shared rule (ADR 0138): one past
  // its deadline, or replaced, can still meet a late payment.
  it("says the payment isn't confirmed yet while it may still become an order", async () => {
    for (const settling of [
      { status: "active", end_reason: null },
      { status: "settling", end_reason: null },
      { status: "expired", end_reason: "lapsed" },
      { status: "expired", end_reason: "superseded" },
    ]) {
      client.fetch.mockResolvedValue({ ...attempt, ...settling, order: null })
      expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("unconfirmed")
    }
  })

  it("never reads a confirm that fails as a failed payment: it is reported, and not confirmed yet", async () => {
    client.fetch.mockRejectedValue(
      new FetchError("Service Unavailable", "Service Unavailable", 503)
    )

    expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("unconfirmed")
    expect(reportFailure).toHaveBeenCalledWith("checkout_confirm_failed", expect.any(FetchError))
  })

  // The store's own (ADR 0150): a browser can send any fields for any attempt, as often as it likes, and
  // each report takes one of the month's.
  it("reports no confirm that the backend refused for what the browser sent", async () => {
    for (const [status, message] of [
      [401, "Unauthorized"],
      [429, customerMessage("rate_limited")],
      [404, `Payment attempt with id '${ATTEMPT_ID}' not found`],
      [400, "Invalid Razorpay payment signature"],
    ] as const) {
      client.fetch.mockRejectedValue(new FetchError(message, "Refused", status))
      expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("unconfirmed")
    }
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("reports a refusal that is the store's own fault, and a confirm that got no answer", async () => {
    const failures = [
      new FetchError("A valid publishable key is required to proceed.", "Bad Request", 400),
      new FetchError("Invalid request: Unrecognized fields", "Bad Request", 400),
      new FetchError("Not Found", "Not Found", 404),
      new FetchError("Cart with id 'cart_1' not found", "Not Found", 404),
      new FetchError("The request conflicted with another request.", "Conflict", 409),
      new FetchError("An unknown error occurred.", "Internal Server Error", 500),
      new TypeError("fetch failed"),
    ]
    for (const failure of failures) {
      client.fetch.mockRejectedValue(failure)
      expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("unconfirmed")
      expect(reportFailure).toHaveBeenLastCalledWith("checkout_confirm_failed", failure)
    }
    expect(reportFailure).toHaveBeenCalledTimes(failures.length)
  })

  it("leaves a payment whose session the backend no longer takes, or that has none, not confirmed yet, so the payment-confirming page asks for a sign-in", async () => {
    client.fetch.mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("unconfirmed")

    client.fetch.mockClear()
    vi.mocked(readSessionToken).mockResolvedValueOnce(null)
    expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("unconfirmed")
    expect(client.fetch).not.toHaveBeenCalled()
  })

  it("asks the backend nothing for an attempt id or a claim that can't be one", async () => {
    for (const [id, claim] of [
      ["pa_1/../confirm", CLAIM],
      [{ id: ATTEMPT_ID }, CLAIM],
      [ATTEMPT_ID, { ...CLAIM, razorpay_order_id: undefined }],
    ] as const) {
      expect(await finishPayment(id, claim)).toBe("unconfirmed")
    }
    expect(client.fetch).not.toHaveBeenCalled()
  })
})

// The checkout's ask once its payment window is gone (ADR 0203). closed-window.spec.ts has it in a browser.
// Here are the answers that no fake there gives.
describe("lookForPayment", () => {
  const PENDING = `NEXT_REDIRECT;/order/confirmed/pending?attempt=${ATTEMPT_ID}`
  const REPLACED = { ...attempt, status: "expired", end_reason: "superseded", order: null }

  it("leaves a payment that goes back for the store's own reason to the payment-confirming page, which says so", async () => {
    for (const refund_reason of ["unavailable", "order_not_made"]) {
      client.fetch.mockResolvedValue({ ...attempt, status: "refunded", refund_reason, order: null })
      await expect(lookForPayment(ATTEMPT_ID)).rejects.toThrow(PENDING)
    }
  })

  it("asks what became of the bag once another press took the attempt's place, and says nothing of it when that read fails", async () => {
    const refused = new FetchError("Service Unavailable", "Service Unavailable", 503)
    client.fetch.mockResolvedValueOnce(REPLACED).mockRejectedValueOnce(refused)
    expect(await lookForPayment(ATTEMPT_ID)).toBe("unknown")
    expect(client.fetch.mock.lastCall![0]).toBe(`/store/carts/${attempt.cart_id}/order`)
    expect(reportFailure).toHaveBeenCalledWith("checkout_confirm_failed", refused)

    // The bag's order is being made that very moment, which is nobody's fault.
    vi.mocked(reportFailure).mockClear()
    const busy = new FetchError("The bag is busy", "Conflict", 409)
    client.fetch.mockResolvedValueOnce(REPLACED).mockRejectedValueOnce(busy)
    expect(await lookForPayment(ATTEMPT_ID)).toBe("unknown")
    expect(reportFailure).not.toHaveBeenCalled()

    client.fetch.mockResolvedValueOnce(REPLACED).mockResolvedValueOnce({ order: null })
    expect(await lookForPayment(ATTEMPT_ID)).toBe("unpaid")
  })

  it("can't say when the store fails or refuses to answer, and reports only the store's own fault", async () => {
    client.fetch.mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await lookForPayment(ATTEMPT_ID)).toBe("unknown")
    expect(reportFailure).not.toHaveBeenCalled()

    client.fetch.mockRejectedValue(new TypeError("fetch failed"))
    expect(await lookForPayment(ATTEMPT_ID)).toBe("unknown")
    expect(reportFailure).toHaveBeenCalledTimes(1)
  })

  it("asks the backend nothing for an id that can't be an attempt's", async () => {
    for (const id of ["pa_1/../confirm", { id: ATTEMPT_ID }, undefined]) {
      expect(await lookForPayment(id)).toBe("unknown")
    }
    expect(client.fetch).not.toHaveBeenCalled()
  })
})
