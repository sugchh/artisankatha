import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { clearCartId, readSessionToken } from "@/lib/medusa/cookies"
import { reportFailure } from "@/lib/report"

import { checkPayment, finishPayment } from "./checkout"

// After Razorpay's window: the press that confirms the payment through its attempt (ADR 0137). The
// backend settles it into the order on time, or late with the pieces still free; a payment it can't
// honour waits for its refund; and Razorpay's webhook can settle it first (ADR 0103), when the
// confirm answers the same order. The cookies and the SDK are stubbed: each case says what the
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
    for (const status of ["refund_pending", "expired"]) {
      client.fetch.mockResolvedValue({ ...attempt, status, order: null })
      expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("changed")
    }
    expect(redirect).not.toHaveBeenCalled()
  })

  it("says the payment isn't confirmed yet while the attempt settles", async () => {
    for (const status of ["active", "settling"]) {
      client.fetch.mockResolvedValue({ ...attempt, status, order: null })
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

  it("says the bag changed when the backend no longer takes the session, or there is none", async () => {
    client.fetch.mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("changed")

    vi.mocked(readSessionToken).mockResolvedValueOnce(null)
    expect(await finishPayment(ATTEMPT_ID, CLAIM)).toBe("changed")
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

// Check payment: the same attempt asked about again with no fields, which the backend settles on
// Razorpay's own record of its order, as often as it is asked (ADR 0137). Slice 61's
// payment-confirming page replaces it.
describe("checkPayment", () => {
  const press = (attempt: string) => {
    const data = new FormData()
    data.set("attempt_id", attempt)
    return data
  }

  it("confirms the attempt with no fields, and opens the order once Razorpay's record shows the payment", async () => {
    client.fetch.mockResolvedValue(attempt)

    await expect(checkPayment(null, press(ATTEMPT_ID))).rejects.toThrow(
      "NEXT_REDIRECT;/order/confirmed/order_1"
    )
    expect(client.fetch).toHaveBeenCalledWith(`/store/payment-attempts/${ATTEMPT_ID}/confirm`, {
      method: "POST",
      body: {},
      headers: { authorization: "Bearer a-token", "x-ak-client-ip": "10.1.2.3" },
    })
  })

  it("answers where the payment stands with the attempt it checked, so the next press checks it again", async () => {
    client.fetch.mockResolvedValue({ ...attempt, status: "active", order: null })
    expect(await checkPayment(null, press(ATTEMPT_ID))).toEqual({
      ok: false,
      code: "unconfirmed",
      attempt: ATTEMPT_ID,
    })

    client.fetch.mockResolvedValue({ ...attempt, status: "refund_pending", order: null })
    expect(await checkPayment(null, press(ATTEMPT_ID))).toEqual({
      ok: false,
      code: "changed",
      attempt: ATTEMPT_ID,
    })
  })

  it("asks the backend nothing for an attempt id that can't be one", async () => {
    expect(await checkPayment(null, press("pa_1/../confirm"))).toMatchObject({
      code: "unconfirmed",
    })
    expect(client.fetch).not.toHaveBeenCalled()
  })
})
