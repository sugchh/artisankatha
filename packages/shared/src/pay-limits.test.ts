import { describe, expect, it } from "vitest"

import { BUSINESS } from "./business"
import { ERROR_CODES, customerMessage } from "./errors"
import { OnlinePaymentResponse } from "./contracts/online-payment"
import {
  fitsOneOnlineOrder,
  onlineClosedSentence,
  opensAgain,
  paymentOpenSentence,
} from "./pay-limits"

// The store's own (ADR 0195): how much an account can hold, order in cash and have given back at one
// time, and what a shopper reads who meets one of the three.

describe("the numbers", () => {
  it("are the owner's, of 23 December 2026", () => {
    expect(BUSINESS.pay_limits).toEqual({
      online_pieces: 10,
      unpaid_holds_a_day: 6,
      payments_back_a_day: 3,
      open_cash_orders: 3,
    })
  })
})

describe("fitsOneOnlineOrder", () => {
  it("takes ten pieces in one order, and not eleven", () => {
    expect([1, 10, 11].map(fitsOneOnlineOrder)).toEqual([true, true, false])
  })
})

describe("the refusals", () => {
  it("say what to do next, and blame nobody", () => {
    const codes = ["too_many_pieces", "unpaid_limit", "payments_back_limit", "cash_orders_open"]
    expect(
      (codes as (keyof typeof ERROR_CODES)[]).map((code) => [
        code,
        ERROR_CODES[code].status,
        customerMessage(code),
      ])
    ).toEqual([
      [
        "too_many_pieces",
        422,
        "An order paid online can have up to 10 pieces. Take some out of your bag, and order them once this one is placed.",
      ],
      [
        "unpaid_limit",
        429,
        "We can hold pieces for you 6 times a day while you pay. You can pay online again once the first of those is a day old.",
      ],
      [
        "payments_back_limit",
        429,
        "We've sent 3 payments back to you in the last day. You can pay online again once the first of those is a day old.",
      ],
      [
        "cash_orders_open",
        422,
        "Up to 3 cash on delivery orders can be on their way to one account or mobile number. Please pay online for this one, or choose cash again once one has arrived.",
      ],
    ])
  })
})

describe("onlineClosedSentence", () => {
  // 6:20 pm in India.
  const now = new Date("2026-12-23T12:50:00.000Z")
  const at = (opens_at: string) => ({ reason: "unpaid_limit", opens_at }) as const

  it("says when paying online opens again, today or tomorrow, never a minute too early", () => {
    expect(onlineClosedSentence(at("2026-12-23T14:35:00.000Z"), now)).toBe(
      "We can hold pieces for you 6 times a day while you pay. You can pay online again from 8:05 pm."
    )
    expect(onlineClosedSentence(at("2026-12-23T14:35:01.000Z"), now)).toContain("from 8:06 pm.")
    expect(
      onlineClosedSentence(
        { reason: "payments_back_limit", opens_at: "2026-12-24T03:30:00.000Z" },
        now
      )
    ).toBe(
      "We've sent 3 payments back to you in the last day. You can pay online again from 9 am tomorrow."
    )
  })

  // The owner's words of 24 December 2026, for the three holds an hour of ADR 0137.
  it("says when the hour's pause is over, and names cash on delivery only where the bag can have it", () => {
    const paused = { reason: "holds_an_hour", opens_at: "2026-12-23T14:35:00.000Z" } as const
    expect(onlineClosedSentence(paused, now, true)).toBe(
      "We can hold pieces for you 3 times an hour while you pay. You can pay online again from 8:05 pm, or choose cash on delivery now."
    )
    expect(onlineClosedSentence(paused, now)).toBe(
      "We can hold pieces for you 3 times an hour while you pay. You can pay online again from 8:05 pm."
    )
    const late = new Date("2026-12-23T18:10:00.000Z")
    const past = { ...paused, opens_at: "2026-12-23T18:49:00.000Z" }
    expect(onlineClosedSentence(past, late, true)).toContain(
      "from 12:19 am tomorrow, or choose cash on delivery now."
    )
  })

  it("counts the day in India", () => {
    // 11:59 pm on the 23rd, then midnight, which is tomorrow.
    expect(opensAgain(new Date("2026-12-23T18:29:00.000Z"), now)).toBe("11:59 pm")
    expect(opensAgain(new Date("2026-12-23T18:30:00.000Z"), now)).toBe("12 am tomorrow")
  })
})

// The owner's words of 25 December 2026, for a press while a payment for another bag is open (ADR 0204).
describe("paymentOpenSentence", () => {
  // 7:58 pm in India.
  const now = new Date("2026-12-25T14:28:00.000Z")

  it("says until when the other payment is open, in India and never a minute too early", () => {
    const at805 = "You have another payment open. Finish it, or try again after 8:05 pm."
    expect(paymentOpenSentence("2026-12-25T14:35:00.000Z", now)).toBe(at805)
    expect(paymentOpenSentence("2026-12-25T14:34:00.001Z", now)).toBe(at805)
    expect(paymentOpenSentence("2026-12-25T14:35:00.001Z", now)).toContain("after 8:06 pm.")
  })
})

describe("OnlinePaymentResponse", () => {
  it("is open, or closed with why and until when", () => {
    const closed = { reason: "unpaid_limit", opens_at: "2026-12-24T03:30:00.000Z" }
    expect(OnlinePaymentResponse.parse({ closed: null })).toEqual({ closed: null })
    expect(OnlinePaymentResponse.parse({ closed })).toEqual({ closed })
    expect(
      OnlinePaymentResponse.safeParse({ closed: { ...closed, reason: "other" } }).success
    ).toBe(false)
  })

  it("says beside it what a press of Pay would be refused for", () => {
    const press = { reason: "holds_an_hour", opens_at: "2026-12-23T14:35:00.000Z" }
    expect(OnlinePaymentResponse.parse({ closed: null, press })).toEqual({ closed: null, press })
  })

  it("says until when a payment of the account is open, or that none is", () => {
    const open = { closed: null, open_payment: { ends_at: "2026-12-25T14:35:00.000Z" } }
    expect(OnlinePaymentResponse.parse(open)).toEqual(open)
    const none = { closed: null, open_payment: null }
    expect(OnlinePaymentResponse.parse(none)).toEqual(none)
  })
})
