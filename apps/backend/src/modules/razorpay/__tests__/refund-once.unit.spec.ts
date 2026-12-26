import { RazorpayError, type RazorpayApi, type RazorpayRefund } from "../client"
import { RefundUnanswered, refundOnce } from "../payments"

// One refund under one receipt, beside a Razorpay whose answer gets lost (ADR 0191). The stand-in
// holds refunds as the real one was seen to in test mode on 23 December 2026: it takes a receipt
// once, whatever the amount, and lists the newest first.

const PAYMENT = "pay_1"
const refundOf = (over: Partial<RazorpayRefund> = {}): RazorpayRefund => ({
  id: "rfnd_1",
  payment_id: PAYMENT,
  amount: 50_000,
  receipt: "ref_A",
  status: "processed",
  utr_or_arn: null,
  ...over,
})

type Answer = "takes" | "takes, and is not heard" | "is away" | "turns away" | "refuses"

function razorpay(answers: Answer[], held: RazorpayRefund[] = []) {
  const receipts: string[] = []
  const unavailable = new RazorpayError("unavailable", "Razorpay is unavailable (refund)")
  const api = {
    paymentRefunds: async () => [...held],
    refund: async (_payment: string, { amount, receipt }: { amount: number; receipt: string }) => {
      receipts.push(receipt)
      const answer = answers.shift()
      if (answer === "refuses") throw new RazorpayError("refused", "not enough balance")
      if (answer === "is away") throw unavailable
      if (answer === "turns away")
        throw new RazorpayError("unavailable", "busy", { turnedAway: true })
      if (held.some((one) => one.receipt === receipt)) {
        throw new RazorpayError("refused", "Duplicate receipt found for this refund request.")
      }
      const made = refundOf({ id: `rfnd_${held.length + 1}`, amount, receipt, status: "pending" })
      held.unshift(made)
      if (answer === "takes, and is not heard") throw unavailable
      return made
    },
  } as unknown as RazorpayApi
  return { api, held, receipts }
}

const ask = { amount: 50_000, receipt: "ref_A", notes: {} }

describe("refundOnce", () => {
  it("finds the refund whose answer was lost, and takes it for the answer", async () => {
    const { api, receipts } = razorpay(["takes, and is not heard"])
    expect(await refundOnce(api, PAYMENT, ask)).toMatchObject({ id: "rfnd_1", receipt: "ref_A" })
    expect(receipts).toEqual(["ref_A"])
  })

  it("says that nobody answered when Razorpay's list doesn't have it, or can't be read, and never that it failed", async () => {
    const away = razorpay(["is away"])
    await expect(refundOnce(away.api, PAYMENT, ask)).rejects.toBeInstanceOf(RefundUnanswered)

    const down = razorpay(["is away"])
    let reads = 0
    down.api.paymentRefunds = async () => {
      if (reads++ === 0) return []
      throw new RazorpayError("unavailable", "Razorpay is unavailable (paymentRefunds)")
    }
    await expect(refundOnce(down.api, PAYMENT, ask)).rejects.toBeInstanceOf(RefundUnanswered)
  })

  it("says that nothing was sent when Razorpay couldn't be read before the refund", async () => {
    const { api, receipts } = razorpay([])
    api.paymentRefunds = async () => {
      throw new RazorpayError("unavailable", "Razorpay is unavailable (paymentRefunds)")
    }
    const failure = await refundOnce(api, PAYMENT, ask).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(RazorpayError)
    expect(failure).not.toBeInstanceOf(RefundUnanswered)
    expect(receipts).toEqual([])
  })

  it("says that nothing was sent when Razorpay turned the refund away unread, for too many requests", async () => {
    const { api, held } = razorpay(["turns away"])
    const failure = await refundOnce(api, PAYMENT, ask).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(RazorpayError)
    expect(failure).not.toBeInstanceOf(RefundUnanswered)
    expect(held).toEqual([])
  })

  it("says that nobody knows when Razorpay turned it away and its list can't be read either", async () => {
    const { api } = razorpay(["turns away"])
    let reads = 0
    api.paymentRefunds = async () => {
      if (reads++ > 0) throw new RazorpayError("unavailable", "Razorpay is unavailable")
      return []
    }
    await expect(refundOnce(api, PAYMENT, ask)).rejects.toBeInstanceOf(RefundUnanswered)
  })

  it("takes the refund that another request under the receipt made first, which Razorpay calls a duplicate", async () => {
    const { api, held } = razorpay(["takes"])
    const list = api.paymentRefunds
    let reads = 0
    api.paymentRefunds = async (payment) => {
      const before = await list(payment)
      // The other request lands just after the first look.
      if (reads++ === 0) held.unshift(refundOf({ id: "rfnd_First", status: "pending" }))
      return before
    }
    expect(await refundOnce(api, PAYMENT, ask)).toMatchObject({ id: "rfnd_First" })
    expect(held).toHaveLength(1)
  })

  it("says that nobody knows when Razorpay calls the receipt a duplicate and its list can't be read for the first", async () => {
    const { api, held } = razorpay(["takes"])
    let reads = 0
    api.paymentRefunds = async () => {
      if (reads++ > 0) throw new RazorpayError("unavailable", "Razorpay is unavailable")
      // The other request lands just after this look.
      held.unshift(refundOf({ id: "rfnd_First", status: "pending" }))
      return []
    }
    await expect(refundOnce(api, PAYMENT, ask)).rejects.toBeInstanceOf(RefundUnanswered)
    expect(held).toHaveLength(1)
  })

  it("says that nobody knows when Razorpay calls the receipt a duplicate, or meets another refund in the same moment, and its list shows none", async () => {
    for (const words of [
      "Duplicate receipt found for this refund request.",
      "invalid request sent",
    ]) {
      const { api } = razorpay([])
      api.refund = async () => {
        throw new RazorpayError("refused", `Razorpay refused the request (refund): ${words}`)
      }
      await expect(refundOnce(api, PAYMENT, ask)).rejects.toBeInstanceOf(RefundUnanswered)
    }
  })

  it("passes a refusal on, and makes nothing", async () => {
    const { api, held } = razorpay(["refuses"])
    await expect(refundOnce(api, PAYMENT, ask)).rejects.toMatchObject({ kind: "refused" })
    expect(held).toEqual([])
  })

  it("makes a refund that Razorpay failed again under a receipt with the number of the try, and each once", async () => {
    const { api, held, receipts } = razorpay(["takes", "takes"], [refundOf({ status: "failed" })])
    expect(await refundOnce(api, PAYMENT, ask)).toMatchObject({ receipt: "ref_A_2" })
    expect(await refundOnce(api, PAYMENT, ask)).toMatchObject({ receipt: "ref_A_2" })

    held[0] = { ...held[0]!, status: "failed" }
    expect(await refundOnce(api, PAYMENT, ask)).toMatchObject({ receipt: "ref_A_3" })
    expect(receipts).toEqual(["ref_A_2", "ref_A_3"])
  })

  it("makes the rest of a refund beside a part that its caller knows of, once, though its answer is lost", async () => {
    const part = refundOf({ id: "rfnd_Part", receipt: "ref_A_2", amount: 20_000 })
    const { api, receipts } = razorpay(
      ["takes, and is not heard"],
      [part, refundOf({ status: "failed" })]
    )
    const rest = { ...ask, amount: 30_000, besides: [part.id] }
    const made = { receipt: "ref_A_3", amount: 30_000 }
    expect(await refundOnce(api, PAYMENT, rest)).toMatchObject(made)
    expect(await refundOnce(api, PAYMENT, rest)).toMatchObject(made)
    expect(receipts).toEqual(["ref_A_3"])
  })

  it("asks its caller before it makes one, with what Razorpay holds, and makes none when the caller says no", async () => {
    const other = refundOf({ id: "rfnd_Other", receipt: null })
    const { api, receipts } = razorpay(["takes"], [other])
    const no = async (held: readonly RazorpayRefund[]) => {
      expect(held).toEqual([other])
      throw new Error("not while that one stands")
    }
    await expect(refundOnce(api, PAYMENT, ask, no)).rejects.toThrow("not while that one stands")
    expect(receipts).toEqual([])
  })
})
