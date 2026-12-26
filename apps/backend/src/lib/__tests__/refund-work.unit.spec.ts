import type { RazorpayRefund } from "../../modules/razorpay/client"
import type { RecordedRefund } from "../../modules/razorpay/payments"
import {
  creditedTwice,
  failedRefunds,
  failureOf,
  heldFor,
  largerByHand,
  failedUnheard,
  madeByHandSince,
  isStillLookedAt,
  isStillUnsent,
  neverSeen,
  ordersToTellOf,
  isSettledReturn,
  offerOf,
  owedNow,
  recordsAfter,
  recordsTold,
  refundWork,
  refundsNotRecorded,
  refundsToFinish,
  refundsWrittenTwice,
  shortOf,
  standingOf,
  wentBack,
  type RefundOrder,
  type RefundPayment,
  type RefundRow,
} from "../refund-work"

// Where an order's refunds stand apart (ADR 0191): Medusa's rows, the order's transactions and what
// Razorpay holds, and when the job looks at them. Amounts of rows are rupees, Razorpay's are paise.

const HOUR = 3_600_000
const at = (iso: string) => new Date(`2026-12-${iso}:00.000Z`)
const PLACED = at("20T09:00")
const DAY = at("21T09:00")

const row = (id: string, amount: number, over: Partial<RefundRow> = {}): RefundRow => ({
  ...{ id, amount, status: "succeeded", idempotency_key: null, deleted_at: null },
  ...{ created_at: DAY, updated_at: DAY },
  ...over,
})
const held = (
  id: string,
  rupees: number,
  receipt: string | null,
  over: Partial<RazorpayRefund> = {}
): RazorpayRefund => ({
  ...{ id, payment_id: "pay_R", amount: rupees * 100, receipt, utr_or_arn: null },
  status: "processed",
  ...over,
})
const entry = (
  refund_id: string,
  receipt: string,
  rupees: number,
  status = "pending"
): RecordedRefund => ({ refund_id, receipt, amount: rupees * 100, status, utr_or_arn: null })

const ATTEMPT = "pa_01OWN"
const payment = (over: Partial<RefundPayment> = {}): RefundPayment => ({
  ...{ id: "pay_01A", provider_id: "pp_razorpay_razorpay", amount: 1598 },
  ...{ captured_at: PLACED, captures: [{ id: "capt_1", amount: 1598 }], refunds: [] },
  data: { attempt_id: ATTEMPT, razorpay_payment_id: "pay_R", refunds: [] },
  ...over,
})
const order = (payments: RefundPayment[], over: Partial<RefundOrder> = {}): RefundOrder => ({
  ...{ id: "order_1", status: "pending", created_at: PLACED, canceled_at: null },
  metadata: { v: 1, attempt_id: ATTEMPT, promise: null },
  transactions: [{ reference: "capture", reference_id: "capt_1", amount: 1598 }],
  payment_collections: [{ payments }],
  ...over,
})
const transaction = (reference_id: string, amount: number) => ({
  ...{ reference: "refund", reference_id, amount: -amount },
})

describe("standingOf", () => {
  // The payment took ₹1,598.
  const standing = (...[rows, recorded, list]: [RefundRow[], RecordedRefund[], RazorpayRefund[]]) =>
    standingOf(rows, recorded, list, 159_800)
  const nothing = { landed: [], unanswered: [], lost: [], unknown: [], failed: [], replaced: [] }

  it("finds nothing apart when Razorpay holds what the store wrote down, and nothing for a refusal", () => {
    const rows = [
      row("ref_A", 500),
      row("ref_B", 300, { status: "failed", deleted_at: DAY }),
      row("ref_C", 200, { idempotency_key: "cancel_pay_01A" }),
    ]
    const list = [held("rfnd_1", 500, "ref_A"), held("rfnd_2", 200, "cancel_pay_01A")]
    expect(standing(rows, [], list)).toEqual(nothing)
  })

  it("finds the refund that went though nobody heard so, whether its row waits or was taken for refused", () => {
    const waits = row("ref_A", 500, { status: "pending" })
    const refused = row("ref_B", 300, { status: "failed", deleted_at: DAY })
    const list = [held("rfnd_1", 500, "ref_A"), held("rfnd_2", 300, "ref_B", { status: "pending" })]
    expect(standing([waits, refused], [], list)).toEqual({ ...nothing, landed: [waits, refused] })
  })

  it("tells one that Razorpay doesn't have from one that it refused", () => {
    const waits = row("ref_A", 500, { status: "pending" })
    const refused = row("ref_B", 300, { status: "failed", deleted_at: DAY })
    expect(standing([waits, refused], [], [])).toEqual({ ...nothing, unanswered: [waits] })
  })

  it("tells one that can still land from one that Razorpay has no room for any more, beside what went back instead", () => {
    const waits = row("ref_A", 500, { status: "pending" })
    const byHand = (rupees: number) => held("rfnd_9", rupees, null)
    expect(standing([waits], [], [byHand(1098)])).toEqual({
      ...{ ...nothing, unanswered: [waits], unknown: [byHand(1098)] },
    })
    expect(standing([waits], [], [byHand(1099)])).toEqual({
      ...{ ...nothing, lost: [waits], unknown: [byHand(1099)] },
    })
    // Two that wait have to fit beside each other, and what failed gave its money back.
    const other = row("ref_B", 700, { status: "pending" })
    const failed = held("rfnd_8", 900, null, { status: "failed" })
    expect(standing([waits, other], [], [failed, byHand(500)])).toEqual({
      ...{ ...nothing, unanswered: [waits], lost: [other], unknown: [byHand(500)] },
    })
  })

  it("never takes one refund at Razorpay for the answer to two rows", () => {
    const refused = row("ref_A", 500, { status: "failed", deleted_at: DAY })
    const again = row("ref_B", 500, { idempotency_key: "ref_A" })
    expect(standing([refused, again], [], [held("rfnd_1", 500, "ref_A")])).toEqual(nothing)
  })

  it("names what nothing of the store's asked for, and knows it once it was taken over by its id", () => {
    const byHand = held("rfnd_9", 400, null)
    expect(standing([], [], [byHand])).toEqual({ ...nothing, unknown: [byHand] })
    expect(standing([row("ref_A", 400, { idempotency_key: "rfnd_9" })], [], [byHand])).toEqual(
      nothing
    )
  })

  it("finds the refund that Razorpay took and failed, until another under its receipt stands", () => {
    const went = row("ref_A", 500)
    const bounced = held("rfnd_1", 500, "ref_A", { status: "failed" })
    expect(standing([went], [], [bounced])).toEqual({ ...nothing, failed: [went] })
    expect(standing([went], [], [held("rfnd_2", 500, "ref_A_2"), bounced])).toEqual(nothing)
  })

  it("takes the refund that the operator made in the dashboard for the failed one it replaces, once", () => {
    const [went, other] = [row("ref_A", 500), row("ref_B", 500)]
    const list = [
      held("rfnd_3", 500, null),
      held("rfnd_2", 500, "ref_B", { status: "failed" }),
      held("rfnd_1", 500, "ref_A", { status: "failed" }),
    ]
    expect(standing([went, other], [], list)).toEqual({
      ...nothing,
      failed: [other],
      replaced: [{ row: went, by: list[0] }],
    })
    // The payment's data keeps which it replaced, so the next look asks for nothing.
    const recorded = [entry("rfnd_1", "ref_A", 500, "failed"), entry("rfnd_3", "ref_A", 500)]
    expect(standing([went], recorded, [list[0]!, list[2]!])).toEqual(nothing)
  })

  it("has nothing left to send again once the whole payment went back in the dashboard: that is for what failed first, and the rest of it is new", () => {
    const [went, bounced] = [row("ref_A", 300), row("ref_B", 500)]
    const failed = held("rfnd_2", 500, "ref_B", { status: "failed" })
    const kept = held("rfnd_1", 300, "ref_A")
    const all = held("rfnd_9", 1298, null)
    expect(standing([went, bounced], [], [all, failed, kept])).toEqual({
      ...nothing,
      unknown: [held("rfnd_9", 798, null)],
      replaced: [{ row: bounced, by: held("rfnd_9", 500, null) }],
    })
    // In two parts, of which the first is less than what failed.
    const [first, second] = [held("rfnd_8", 400, null), held("rfnd_9", 898, null)]
    expect(standing([went, bounced], [], [first, second, failed, kept])).toEqual({
      ...nothing,
      unknown: [held("rfnd_9", 798, null)],
      replaced: [
        { row: bounced, by: first },
        { row: bounced, by: held("rfnd_9", 100, null) },
      ],
    })
    // The next look, once the rest of it has a row.
    const rest = row("ref_C", 798, { idempotency_key: "rfnd_9" })
    const recorded = [entry("rfnd_2", "ref_B", 500, "failed"), entry("rfnd_9", "ref_B", 500)]
    expect(standing([went, bounced, rest], recorded, [all, failed, kept])).toEqual(nothing)
    expect(standing([went, bounced, rest], [], [all, failed, kept])).toEqual(nothing)
  })

  it("takes the dashboard's refunds for what failed when they don't fit beside it: with more, and in part", () => {
    const [bounced, whole] = [row("ref_A", 500), row("ref_B", 1000)]
    const failed = held("rfnd_1", 500, "ref_A", { status: "failed" })
    // ₹500 and ₹1,200 are more than the ₹1,598 that was paid.
    expect(standing([bounced], [], [held("rfnd_9", 1200, null), failed])).toEqual({
      ...nothing,
      unknown: [held("rfnd_9", 700, null)],
      replaced: [{ row: bounced, by: held("rfnd_9", 500, null) }],
    })
    const [part, other] = [
      held("rfnd_9", 800, null),
      held("rfnd_2", 1000, "ref_B", { status: "failed" }),
    ]
    expect(standing([whole], [], [part, other])).toEqual({
      ...nothing,
      failed: [whole],
      replaced: [{ row: whole, by: part }],
    })
    // The next look, once the records say so, and the one after the rest was sent.
    const recorded = [entry("rfnd_2", "ref_B", 1000, "failed"), entry("rfnd_9", "ref_B", 800)]
    expect(standing([whole], recorded, [part, other])).toEqual({ ...nothing, failed: [whole] })
    expect(shortOf(whole, recorded)).toBe(20_000)
    const rest = held("rfnd_3", 200, "ref_B_2")
    expect(standing([whole], recorded, [rest, part, other])).toEqual(nothing)
  })

  it("sends nothing again that Razorpay's list leaves out: only its own word that one failed counts", () => {
    expect(standing([row("ref_A", 500)], [entry("rfnd_1", "ref_A", 500)], [])).toEqual(nothing)
  })

  it("takes no refund from the dashboard that failed for one that went", () => {
    const byHand = held("rfnd_9", 400, null, { status: "failed" })
    expect(standing([], [], [byHand])).toEqual(nothing)
  })
})

describe("failedUnheard", () => {
  const [STANDS, CANCELLED] = [{ status: "pending" }, { status: "canceled" }]
  // The payment took ₹1,598.
  const unheard = (...[order, rows, list]: [{ status: string }, RefundRow[], RazorpayRefund[]]) =>
    failedUnheard(order, rows, list, 159_800, at("24T09:00"))
  const failed = (id: string, rupees: number, receipt: string) =>
    held(id, rupees, receipt, { status: "failed" })
  const hidden = { status: "failed", deleted_at: DAY }

  it("finds the refund that waits for an answer and that Razorpay took and failed, until another under its receipt stands", () => {
    const waits = row("ref_A", 500, { status: "pending" })
    const first = failed("rfnd_1", 500, "ref_A")
    expect(unheard(STANDS, [waits], [first])).toEqual([waits])
    expect(unheard(STANDS, [waits], [held("rfnd_2", 500, "ref_A_2"), first])).toEqual([])
  })

  it("finds none that Razorpay never got, that is on its way, or that the order has already", () => {
    const waits = row("ref_A", 500, { status: "pending" })
    expect(unheard(CANCELLED, [waits], [])).toEqual([])
    const onItsWay = held("rfnd_1", 500, "ref_A", { status: "pending" })
    expect(unheard(CANCELLED, [waits], [onItsWay])).toEqual([])
    expect(unheard(CANCELLED, [row("ref_A", 500)], [failed("rfnd_1", 500, "ref_A")])).toEqual([])
  })

  it("finds one that Medusa hid on a cancelled order alone: on one that stands the operator read that nothing went", () => {
    const refused = row("ref_A", 1598, hidden)
    const list = [failed("rfnd_1", 1598, "ref_A")]
    expect(unheard(CANCELLED, [refused], list)).toEqual([refused])
    expect(unheard(STANDS, [refused], list)).toEqual([])
  })

  it("finds of the hidden ones the last first, and none that the payment has no room for beside the others", () => {
    const [early, whole, rest] = [
      row("ref_A", 500, hidden),
      row("ref_B", 1598, { ...hidden, created_at: at("22T09:00") }),
      row("ref_C", 1098, { ...hidden, created_at: at("23T09:00") }),
    ]
    const list = [
      failed("rfnd_3", 1098, "ref_C"),
      failed("rfnd_2", 1598, "ref_B"),
      failed("rfnd_1", 500, "ref_A"),
    ]
    expect(unheard(CANCELLED, [early, whole], list)).toEqual([whole])
    expect(unheard(CANCELLED, [early, whole, rest], list)).toEqual([rest, early])
    const went = row("ref_D", 500)
    expect(unheard(CANCELLED, [early, whole, rest, went], list)).toEqual([rest])
    // The whole went after all, which this look finds too.
    const landed = held("rfnd_4", 1598, "ref_B")
    expect(unheard(CANCELLED, [early, whole], [landed, list[2]!])).toEqual([])
  })

  it("keeps the room of a later one that was asked for just now, since Razorpay's list may still be about to show it", () => {
    const early = row("ref_A", 500, hidden)
    const list = [failed("rfnd_1", 500, "ref_A")]
    const whole = (updated_at: Date) =>
      row("ref_B", 1598, { ...hidden, created_at: at("23T09:00"), updated_at })
    expect(unheard(CANCELLED, [early, whole(at("24T08:51"))], list)).toEqual([])
    expect(unheard(CANCELLED, [early, whole(at("24T08:49"))], list)).toEqual([early])
    // It keeps none from one that was asked for after it.
    const last = row("ref_C", 1598, { ...hidden, created_at: at("24T08:59") })
    const both = [failed("rfnd_2", 1598, "ref_C"), ...list]
    expect(unheard(CANCELLED, [early, whole(at("24T08:51")), last], both)).toEqual([last])
  })
})

describe("recordsAfter", () => {
  it("keeps where Razorpay has each refund now, and names those that it failed since the last look, once", () => {
    const rows = [row("ref_A", 500), row("ref_B", 300)]
    const before = [entry("rfnd_1", "ref_A", 500), entry("rfnd_2", "ref_B", 300)]
    const list = [
      held("rfnd_2", 300, "ref_B", { utr_or_arn: "ARN1" }),
      held("rfnd_1", 500, "ref_A", { status: "failed" }),
    ]
    const failed = entry("rfnd_1", "ref_A", 500, "failed")
    const processed = { ...entry("rfnd_2", "ref_B", 300, "processed"), utr_or_arn: "ARN1" }
    expect(recordsAfter(rows, before, list, [])).toEqual({
      records: [failed, processed],
      failed: [failed],
    })
    expect(recordsAfter(rows, [failed, processed], list, [])).toEqual({
      records: [failed, processed],
      failed: [],
    })
  })

  it("keeps Razorpay's own time of a refund, also of one that was recorded without it", () => {
    const before = [entry("rfnd_1", "ref_A", 500)]
    const list = [
      held("rfnd_1", 500, "ref_A", { created_at: 1_790_000_060 }),
      held("rfnd_3", 300, "ref_B", { created_at: 1_790_000_120 }),
    ]
    const rows = [row("ref_A", 500), row("ref_B", 300)]
    const { records } = recordsAfter(rows, before, list, [])
    expect(records.map(({ created_at }) => created_at)).toEqual([1_790_000_060, 1_790_000_120])
    // A list without the time takes nothing away, and changes nothing.
    const untimed = list.map(({ created_at: _, ...one }) => one)
    expect(recordsAfter(rows, records, untimed, []).records).toStrictEqual(records)
    expect(recordsAfter([rows[0]!], before, [untimed[0]!], []).records).toStrictEqual([
      { ...before[0], status: "processed" },
    ])
  })

  it("keeps the mark of one that a press was answered about", () => {
    const marked = {
      ...entry("rfnd_1", "ref_A", 500, "failed"),
      told_at: "2026-12-21T09:00:00.000Z",
    }
    const list = [held("rfnd_1", 500, "ref_A", { status: "failed" })]
    expect(recordsAfter([row("ref_A", 500)], [marked], list, []).records).toEqual([marked])
  })

  it("adds one that was sent again and not heard, and names it when Razorpay failed that too", () => {
    const [went, waits] = [row("ref_A", 500), row("ref_B", 300, { status: "pending" })]
    const before = [entry("rfnd_1", "ref_A", 500, "failed")]
    const first = held("rfnd_1", 500, "ref_A", { status: "failed" })
    const other = held("rfnd_2", 300, "ref_B")
    const again = held("rfnd_3", 500, "ref_A_2")
    expect(recordsAfter([went, waits], before, [again, other, first], [])).toEqual({
      records: [...before, entry("rfnd_3", "ref_A", 500, "processed")],
      failed: [],
    })
    const twice = entry("rfnd_3", "ref_A", 500, "failed")
    expect(
      recordsAfter([went, waits], before, [{ ...again, status: "failed" }, other, first], [])
    ).toEqual({ records: [...before, twice], failed: [twice] })
  })

  it("has the dashboard's refund under the receipt of the one it replaced, with the part that did", () => {
    const by = held("rfnd_9", 500, null)
    const replaced = [{ row: row("ref_A", 500), by }]
    expect(recordsAfter([], [], [held("rfnd_9", 1598, null)], replaced).records).toEqual([
      entry("rfnd_9", "ref_A", 500, "processed"),
    ])
  })
})

describe("recordsTold and heldFor", () => {
  const AT = "2026-12-21T09:00:00.000Z"
  const three = [
    entry("rfnd_1", "ref_A", 200),
    entry("rfnd_2", "ref_B", 300),
    entry("rfnd_3", "ref_C", 700),
  ]
  const nothingElse = { amounts: [], meant: [] }
  const both = { ...nothingElse, told: ["rfnd_1", "rfnd_2"] }
  const askedAbout = (records: readonly RecordedRefund[], ...asks: number[]) =>
    heldFor(records, asks).map(({ refund_id }) => refund_id)

  it("marks the refunds that an answer spoke of, and holds none of them when it said that the press was done", () => {
    const [first, second, third] = three
    expect(recordsTold(three, both, false, AT)).toEqual([
      { ...first, told_at: AT },
      { ...second, told_at: AT },
      third,
    ])
  })

  it("holds each that it told of in words for its own amount, and all of them for what they come to", () => {
    const records = recordsTold(three, both, true, AT)
    expect(records.map(({ told_at }) => told_at)).toEqual([AT, AT, undefined])
    expect(askedAbout(records, 20_000)).toEqual(["rfnd_1"])
    expect(askedAbout(records, 30_000)).toEqual(["rfnd_2"])
    expect(askedAbout(records, 50_000)).toEqual(["rfnd_1", "rfnd_2"])
    // The last part of a payment is a paisa less than what was typed: either is what is asked for.
    expect(askedAbout(records, 29_999, 30_000)).toEqual(["rfnd_2"])
    expect(askedAbout(records, 70_000)).toEqual([])
    expect(askedAbout(records, 5_000)).toEqual([])
  })

  it("holds the rest of a refund that the bank failed for the whole of it too", () => {
    const rest = { ...nothingElse, told: ["rfnd_1"], amounts: [50_000] }
    const records = recordsTold(three, rest, true, AT)
    expect([askedAbout(records, 20_000), askedAbout(records, 50_000)]).toEqual([
      ["rfnd_1"],
      ["rfnd_1"],
    ])
  })

  it("lets go of those that the operator sent another beside, and of no other", () => {
    const records = recordsTold(three, both, true, AT)
    const another = { ...nothingElse, told: ["rfnd_3"], meant: ["rfnd_1"] }
    const after = recordsTold(records, another, false, "2026-12-21T10:00:00.000Z")
    expect(askedAbout(after, 20_000)).toEqual([])
    expect(askedAbout(after, 30_000)).toEqual(["rfnd_2"])
    expect(after[0]).toEqual({ ...three[0], told_at: AT })
  })

  it("holds nothing for one that Razorpay failed since", () => {
    const [first, ...others] = recordsTold(three, both, true, AT)
    expect(askedAbout([{ ...first!, status: "failed" }, ...others], 20_000)).toEqual([])
  })
})

describe("largerByHand", () => {
  it("is what the dashboard gave back after a failed refund when it is more than that one, and nothing from before it, of less, or by the store's own", () => {
    const failed = entry("rfnd_2", "ref_A", 500, "failed")
    const larger = entry("rfnd_6", "rfnd_6", 700)
    const others = [
      failed,
      entry("rfnd_3", "ref_B", 900),
      entry("rfnd_4", "rfnd_4", 300),
      entry("rfnd_5", "rfnd_5", 800, "failed"),
    ]
    expect(largerByHand(row("ref_A", 500), [...others, larger])).toBe(larger)
    expect(largerByHand(row("ref_A", 500), [larger, ...others])).toBeUndefined()
  })
})

describe("madeByHandSince", () => {
  it("is what the dashboard gave back after a refund was asked for in Admin, and nothing from before it or by the store's own", () => {
    const later = { created_at: at("21T10:00") }
    const asked = row("ref_A", 500, { status: "pending" })
    const rows = [
      row("ref_0", 100, { idempotency_key: "rfnd_0", created_at: at("21T08:00") }),
      asked,
      row("ref_B", 700, { idempotency_key: "rfnd_1", ...later }),
      row("ref_C", 300, later),
    ]
    expect(madeByHandSince(asked, rows)).toEqual([70_000])
  })
})

describe("neverSeen", () => {
  it("is the last refund of the amount that didn't go as far as the store knows, whose receipt the next one takes", () => {
    const gone = { status: "failed", deleted_at: DAY }
    const [first, last] = [
      row("ref_A", 500, gone),
      row("ref_B", 500, { ...gone, created_at: at("22T09:00") }),
    ]
    const others = [
      row("ref_C", 300, gone),
      row("ref_D", 500, { ...gone, idempotency_key: "rfnd_9", created_at: at("23T09:00") }),
      row("ref_E", 500),
      row("ref_F", 500, { status: "pending" }),
    ]
    expect(neverSeen([last, first, ...others], 500)).toBe(last)
    expect(neverSeen(others, 500)).toBeUndefined()
  })
})

describe("failedRefunds", () => {
  const STANDS = { status: "pending" }
  const failed = entry("rfnd_1", "ref_A", 500, "failed")

  it("has what is still to go of one that Razorpay failed, until another under its receipt is on its way", () => {
    const went = row("ref_A", 500)
    expect(failedRefunds(STANDS, [went], [failed])).toEqual([{ row: went, left: 50_000 }])
    const byHand = entry("rfnd_9", "ref_A", 300, "processed")
    expect(failedRefunds(STANDS, [went], [failed, byHand])).toEqual([{ row: went, left: 20_000 }])
    const again = entry("rfnd_2", "ref_A", 500)
    expect(failedRefunds(STANDS, [went], [failed, again])).toEqual([])
    // Razorpay's least refund is ₹1.
    const nearly = entry("rfnd_9", "ref_A", 499.5, "processed")
    expect(failedRefunds(STANDS, [went], [failed, nearly])).toEqual([])
  })

  it("has none that stands, that Razorpay refused, that nobody answered for, or that no record names", () => {
    const rows = [
      row("ref_B", 200),
      row("ref_C", 300, { status: "failed", deleted_at: DAY }),
      row("ref_D", 400, { status: "pending" }),
      row("ref_E", 100),
    ]
    const recorded = [
      entry("rfnd_2", "ref_B", 200, "processed"),
      entry("rfnd_3", "ref_C", 300, "failed"),
      entry("rfnd_4", "ref_D", 400, "failed"),
    ]
    expect(failedRefunds(STANDS, rows, recorded)).toEqual([])
  })

  it("names more that went back from the dashboard since, but of a cancelled order, whose money all goes back", () => {
    const went = row("ref_A", 500)
    const recorded = [failed, entry("rfnd_9", "rfnd_9", 700, "processed")]
    expect(failedRefunds(STANDS, [went], recorded)).toEqual([
      { row: went, left: 50_000, beside: 70_000 },
    ])
    expect(failedRefunds({ status: "canceled" }, [went], recorded)).toEqual([
      { row: went, left: 50_000 },
    ])
  })
})

describe("wentBack", () => {
  const paid = (refunds: RefundRow[], records: RecordedRefund[]) =>
    wentBack(order([payment({ refunds, data: { attempt_id: ATTEMPT, refunds: records } })]))

  it("is what a payment gave back, without what is still to go of a refund that Razorpay failed", () => {
    const rows = [row("ref_A", 500), row("ref_B", 200)]
    const [failed, stands] = [
      entry("rfnd_1", "ref_A", 500, "failed"),
      entry("rfnd_2", "ref_B", 200),
    ]
    expect(paid(rows, [stands])).toBe(70_000)
    expect(paid(rows, [failed, stands])).toBe(20_000)
    // The dashboard gave a part of it, and then the operator's press sent the rest.
    const part = entry("rfnd_3", "ref_A", 300, "processed")
    expect(paid(rows, [failed, stands, part])).toBe(50_000)
    expect(paid(rows, [failed, stands, part, entry("rfnd_4", "ref_A", 200)])).toBe(70_000)
    expect(paid(rows.slice(0, 1), [failed])).toBe(0)
  })
})

describe("failureOf", () => {
  it("is the refund at Razorpay that failed last under the row's receipt, whatever the dashboard gave after it", () => {
    const recorded = [
      entry("rfnd_1", "ref_A", 500, "failed"),
      entry("rfnd_2", "ref_B", 500, "failed"),
      entry("rfnd_3", "ref_A", 500, "failed"),
      entry("rfnd_4", "ref_A", 200, "processed"),
    ]
    expect(failureOf(row("ref_A", 500), recorded)).toBe("rfnd_3")
  })
})

describe("isStillUnsent", () => {
  const STANDS = { status: "pending" }
  const unsent = { receipt: "ref_A", amount_paise: 50_000, asked_at: DAY }
  const after = at("21T09:01")
  const waits = (...refunds: RefundRow[]) => isStillUnsent(STANDS, payment({ refunds }), unsent)

  it("is so until a refund of its amount goes after it, whoever makes that", () => {
    expect(waits()).toBe(true)
    expect(waits(row("ref_B", 500, { created_at: after }))).toBe(false)
    // One that went before it, one of another amount, and one that didn't go.
    expect(waits(row("ref_B", 500, { created_at: PLACED }))).toBe(true)
    expect(waits(row("ref_B", 499.99, { created_at: after }))).toBe(true)
    const refused = { status: "failed", deleted_at: after, created_at: after }
    expect(waits(row("ref_B", 500, refused))).toBe(true)
    expect(waits(row("ref_B", 500, { status: "pending", created_at: after }))).toBe(true)
  })

  it("isn't so once it was asked for again under its receipt, while nobody knows what became of it too", () => {
    const again = { idempotency_key: "ref_A", created_at: after }
    expect(waits(row("ref_B", 500, again))).toBe(false)
    expect(waits(row("ref_B", 500, { ...again, status: "pending" }))).toBe(false)
    const refused = { ...again, status: "failed", deleted_at: after }
    expect(waits(row("ref_B", 500, refused))).toBe(true)
  })

  it("isn't so of a cancelled order, or once less is left than Razorpay refunds", () => {
    expect(isStillUnsent({ status: "canceled" }, payment(), unsent)).toBe(false)
    expect(waits(row("ref_B", 1597.5, { created_at: after }))).toBe(false)
    expect(waits(row("ref_B", 1597, { created_at: after }))).toBe(true)
  })
})

describe("ordersToTellOf", () => {
  const DUE = at("22T09:00")
  const told = (told_at: Date | null, looked: Date | null, now: Date) =>
    ordersToTellOf(
      [{ order_id: "order_1", told_at }],
      new Map(looked ? [["order_1", looked]] : []),
      now
    )

  it("has one that was told a day ago, and one that never was, however long the refund is there", () => {
    expect(told(DAY, DAY, at("22T08:57"))).toEqual([])
    // A run can start a moment sooner than a day after the last.
    expect(told(DAY, DAY, at("22T08:58"))).toEqual(["order_1"])
    expect(told(DAY, null, at("31T09:00"))).toEqual(["order_1"])
    expect(told(null, null, DAY)).toEqual(["order_1"])
  })

  it("leaves one for an hour after a look that told nothing though it was due", () => {
    expect(told(DAY, DUE, at("22T09:05"))).toEqual([])
    expect(told(DAY, DUE, at("22T10:00"))).toEqual(["order_1"])
    expect(told(null, DAY, at("21T09:05"))).toEqual([])
    // A look from before it was due was at something else.
    expect(told(DAY, at("22T08:30"), DUE)).toEqual(["order_1"])
  })
})

describe("refundsWrittenTwice", () => {
  const ids = (refunds: RefundRow[], transactions: ReturnType<typeof transaction>[]) =>
    refundsWrittenTwice(
      order([payment({ refunds })], {
        transactions: transactions.map((one, index) => ({ id: `trx_${index}`, ...one })),
      })
    )

  it("names every transaction of a refund but the first, under the refund's id or, as a Cancel order writes it, the payment's", () => {
    const rows = [row("ref_A", 500), row("ref_B", 1098)]
    const once = [transaction("ref_A", 500), transaction("ref_B", 1098)]
    expect(ids(rows, once)).toEqual([])
    expect(ids(rows, [...once, transaction("ref_A", 500)])).toEqual(["trx_2"])
    expect(ids(rows, [transaction("pay_01A", 1098), ...once])).toEqual(["trx_0"])
  })

  it("leaves a cancellation's transaction that is the only word of its refund, though another of its amount is written", () => {
    const rows = [row("ref_A", 500), row("ref_B", 500)]
    expect(ids(rows, [transaction("ref_A", 500), transaction("pay_01A", 500)])).toEqual([])
    expect(ids([row("ref_A", 500)], [transaction("pay_01A", 1098)])).toEqual([])
  })
})

describe("creditedTwice", () => {
  const twice = (refunds: number[], lines: number[]) =>
    creditedTwice({
      ...order([payment({ refunds: refunds.map((amount, at) => row(`ref_${at}`, amount)) })]),
      credit_lines: lines.map((amount) => ({ amount })),
    })

  it("is the line that is there twice when more was credited than went back, until it was taken back", () => {
    expect(twice([500], [500, 500])).toBe(50_000)
    expect(twice([500, 200], [200, 500, 200])).toBe(20_000)
    // Of ₹500 that went, ₹200 was owed.
    expect(twice([500], [300, 300])).toBe(30_000)
    expect(twice([500], [500, 500, -500])).toBe(0)
  })

  it("is nothing for refunds of one amount, nor for a credit that no refund explains", () => {
    expect(twice([500, 500], [500, 500])).toBe(0)
    expect(twice([1000], [300, 300])).toBe(0)
    expect(twice([500], [800])).toBe(0)
  })
})

describe("refundsNotRecorded", () => {
  it("names the refund that went and that the order's transactions don't have", () => {
    const [first, second] = [row("ref_A", 500), row("ref_B", 100)]
    const one = payment({ refunds: [first, second, row("ref_C", 50, { status: "pending" })] })
    const transactions = [transaction("ref_B", 100)]
    expect(refundsNotRecorded(order([one], { transactions }))).toEqual([
      { payment: one, refund: first },
    ])
  })

  it("counts the transaction of a cancellation, which names the payment, for one refund of its amount", () => {
    const refunds = [row("ref_A", 500), row("ref_B", 1098)]
    const transactions = [transaction("ref_A", 500), transaction("pay_01A", 1098)]
    expect(refundsNotRecorded(order([payment({ refunds })], { transactions }))).toEqual([])
    const twice = [row("ref_A", 500), row("ref_B", 500)]
    const [missing] = refundsNotRecorded(
      order([payment({ refunds: twice })], { transactions: [transaction("pay_01A", 500)] })
    )
    expect(missing?.refund.id).toBe("ref_B")
  })

  it("leaves out the refund of a payment that another attempt took", () => {
    const data = { attempt_id: "pa_01OTHER", razorpay_payment_id: "pay_Q" }
    expect(refundsNotRecorded(order([payment({ data, refunds: [row("ref_A", 1598)] })]))).toEqual(
      []
    )
  })
})

describe("refundWork", () => {
  const cancelled = { status: "canceled", canceled_at: DAY }

  it("is nothing for an order whose refunds are at their end", () => {
    const refunds = [row("ref_A", 1598)]
    const data = { attempt_id: ATTEMPT, refunds: [entry("rfnd_1", "ref_A", 1598, "processed")] }
    const transactions = [transaction("pay_01A", 1598)]
    expect(refundWork(order([payment({ refunds, data })], { ...cancelled, transactions }))).toEqual(
      []
    )
    expect(refundWork(order([payment()]))).toEqual([])
  })

  it("has a refund that nobody answered for, one that Razorpay hasn't processed, and one it failed", () => {
    const transactions = [transaction("ref_B", 100), transaction("ref_C", 100)]
    const later = at("21T10:00")
    const refunds = [
      row("ref_A", 500, { status: "pending" }),
      row("ref_B", 100),
      row("ref_C", 100, { created_at: later }),
    ]
    const data = {
      attempt_id: ATTEMPT,
      refunds: [entry("rfnd_1", "ref_B", 100), entry("rfnd_2", "ref_C", 100, "failed")],
    }
    expect(refundWork(order([payment({ refunds, data })], { transactions }))).toEqual([
      { since: DAY },
      { since: DAY },
      { since: later },
    ])
  })

  it("has one that nobody answered for from its last press on, and of a cancelled order from its first: the job asks for that one itself", () => {
    const again = at("21T10:00")
    const refunds = [row("ref_A", 1598, { status: "pending", updated_at: again })]
    expect(refundWork(order([payment({ refunds })]))).toEqual([{ since: again }])
    expect(refundWork(order([payment({ refunds })], cancelled))).toContainEqual({ since: DAY })
    expect(refundWork(order([payment({ refunds })], cancelled))).not.toContainEqual({
      since: again,
    })
  })

  it("has one that failed for as long as a part of it is still to go, or is on its way", () => {
    const refunds = [row("ref_A", 1598)]
    const transactions = [transaction("ref_A", 1598)]
    const work = (...recorded: RecordedRefund[]) => {
      const data = { attempt_id: ATTEMPT, refunds: recorded }
      return refundWork(order([payment({ refunds, data })], { transactions }))
    }
    const failed = entry("rfnd_1", "ref_A", 1598, "failed")
    const byHand = entry("rfnd_2", "ref_A", 1000, "processed")
    expect(work(failed, byHand)).toEqual([{ since: DAY }])
    expect(work(failed, byHand, entry("rfnd_3", "ref_A", 598))).toEqual([{ since: DAY }])
    expect(work(failed, byHand, entry("rfnd_3", "ref_A", 598, "processed"))).toEqual([])
    // Less than Razorpay's least refund stays.
    expect(work(entry("rfnd_1", "ref_A", 1597.5, "processed"))).toEqual([])
  })

  it("has what a cancelled order kept, from its cancellation, or from a capture that came after it", () => {
    expect(refundWork(order([payment()], cancelled))).toEqual([{ since: DAY }])
    const late = payment({ captured_at: at("21T12:00") })
    expect(refundWork(order([late], cancelled))).toEqual([{ since: at("21T12:00") }])
  })

  it("has nothing for the payment of another attempt, which its own attempt gives back", () => {
    const data = { attempt_id: "pa_01OTHER", razorpay_payment_id: "pay_Q" }
    const cash = payment({ id: "pay_01C", provider_id: "pp_cod_cod", captures: [], data: {} })
    expect(refundWork(order([payment({ data }), cash], cancelled))).toEqual([])
  })
})

describe("refundsToFinish", () => {
  const owed = order([payment()], { status: "canceled", canceled_at: DAY })
  const asks = (now: Date, looked?: Date) =>
    refundsToFinish([owed], new Map(looked ? [["order_1", looked]] : []), now)

  it("looks from 10 minutes on, once an hour for 3 days, once a day until 30 days are over, and then never", () => {
    const from = (hours: number) => new Date(DAY.getTime() + hours * HOUR)
    expect(asks(from(0.15))).toEqual([])
    expect(asks(from(0.17))).toEqual(["order_1"])
    expect(asks(from(1), from(0.17))).toEqual([])
    expect(asks(from(1.17), from(0.17))).toEqual(["order_1"])
    expect(asks(from(75), from(73.5))).toEqual([])
    expect(asks(from(98), from(73.5))).toEqual(["order_1"])
    expect(asks(from(30 * 24 - 1), from(29 * 24 - 1))).toEqual(["order_1"])
    expect(asks(from(30 * 24 + 1))).toEqual([])
  })

  it("isn't put off by a look at something that came before", () => {
    const before = new Date(DAY.getTime() + 5 * 60_000)
    expect(asks(new Date(DAY.getTime() + 11 * 60_000), before)).toEqual(["order_1"])
  })

  it("takes the order it left the longest first", () => {
    const other = { ...owed, id: "order_2" }
    const looked = new Map([["order_1", new Date(DAY.getTime() + HOUR)]])
    const now = new Date(DAY.getTime() + 3 * HOUR)
    expect(refundsToFinish([owed, other], looked, now)).toEqual(["order_2", "order_1"])
  })
})

describe("isStillLookedAt", () => {
  const from = (days: number, hours = 0) => new Date(DAY.getTime() + (days * 24 + hours) * HOUR)
  const cancelled = (over: Partial<RefundPayment> = {}) =>
    order([payment(over)], { status: "canceled", canceled_at: DAY })

  it("is so for the 30 days in which the job looks at what a cancelled order kept", () => {
    expect(isStillLookedAt(cancelled(), from(0))).toBe(true)
    expect(isStillLookedAt(cancelled(), from(30))).toBe(true)
    expect(isStillLookedAt(cancelled(), from(30, 1))).toBe(false)
  })

  it("isn't so for longer of a payment that was captured after the cancellation: the job finds the order by that", () => {
    const late = cancelled({ captured_at: from(2) })
    expect(isStillLookedAt(late, from(30))).toBe(true)
    expect(isStillLookedAt(late, from(31))).toBe(false)
  })

  it("is so again once a press after that had no answer, and not once a part of it went", () => {
    const pressed = (status: string) => {
      const [created_at, updated_at] = [from(40), from(40)]
      const data = { attempt_id: ATTEMPT, refunds: [entry("rfnd_1", "ref_A", 500, "processed")] }
      const refunds = [row("ref_A", 500, { status, created_at, updated_at })]
      const transactions = [transaction("ref_A", 500)]
      return { ...cancelled({ refunds, data }), transactions }
    }
    expect(isStillLookedAt(pressed("pending"), from(41))).toBe(true)
    expect(isStillLookedAt(pressed("succeeded"), from(41))).toBe(false)
  })
})

describe("isSettledReturn", () => {
  const line = (detail: object) => ({ detail })
  const settled = (outstanding: number, ...lines: ReturnType<typeof line>[]) =>
    isSettledReturn({ summary: { pending_difference: outstanding } }, lines)

  it("is an order whose pieces came back, whole or damaged, and that owes its shopper nothing more", () => {
    expect(settled(0, line({ return_received_quantity: 1 }))).toBe(true)
    expect(settled(0, line({}), line({ return_dismissed_quantity: 1 }))).toBe(true)
    // The shopper owes for a piece that an edit added.
    expect(settled(1499, line({ return_received_quantity: 1 }))).toBe(true)
  })

  it("isn't one that still owes for them, but for less than a paisa of a refund's own rounding", () => {
    expect(settled(-1499, line({ return_received_quantity: 1 }))).toBe(false)
    expect(settled(-0.01, line({ return_received_quantity: 1 }))).toBe(false)
    expect(settled(-0.0033, line({ return_received_quantity: 1 }))).toBe(true)
  })

  it("isn't one of which no piece came back: none asked back, one on its way, or one that a claim writes off", () => {
    expect(settled(0, line({ return_requested_quantity: 1 }))).toBe(false)
    expect(settled(0, line({ written_off_quantity: 1 }))).toBe(false)
    expect(settled(0, line({ return_received_quantity: 0, return_dismissed_quantity: 0 }))).toBe(
      false
    )
    expect(isSettledReturn({ summary: null }, [null, {}])).toBe(false)
  })
})

// ADR 0206: what the operator is told that a shopper waits for goes by it.
describe("owedNow", () => {
  const owed = (outstanding: number, credited: number, return_requested_total = 0) =>
    owedNow(
      { summary: { pending_difference: outstanding }, credit_lines: [{ amount: credited }] },
      [{ return_requested_total }]
    )

  it("is what Admin offers, less what went back before and the pieces that aren't here yet", () => {
    expect(owed(-1499, 0)).toBe(149_900)
    expect(owed(-1499, 500)).toBe(99_900)
    expect(owed(-1499, 1499)).toBe(0)
    expect(owed(-2998, 0, 1499)).toBe(149_900)
  })

  it("is nothing for an order that owes nothing, or that its shopper owes for", () => {
    expect(owed(0, 500)).toBe(0)
    expect(owed(1499, 0)).toBe(0)
    expect(owedNow({ summary: null }, [])).toBe(0)
  })
})

describe("offerOf", () => {
  const sums = (outstanding: number, ...credits: number[]) => ({
    summary: { pending_difference: outstanding },
    credit_lines: credits.map((amount) => ({ amount })),
  })
  const offer = (...[outstanding, ...credits]: [number, ...number[]]) =>
    offerOf(sums(outstanding, ...credits), [])

  it("says what is left of what Admin offers once what went back before is taken off", () => {
    const [offered, away] = [149_900, 0]
    expect(offer(-1499, 1499)).toEqual({ offered, before: 149_900, away, left: 0 })
    expect(offer(-1499, 500)).toEqual({ offered, before: 50_000, away, left: 99_900 })
    expect(offer(-1499, 500, 200)).toEqual({ offered, before: 70_000, away, left: 79_900 })
    expect(offer(-500, 1499)).toEqual({ offered: 50_000, before: 149_900, away, left: 0 })
  })

  it("is nothing for the ordinary refunds: of a piece that came back first, or of nothing owed", () => {
    expect(offer(-1499)).toBeNull()
    expect(offer(0, 500)).toBeNull()
    expect(offer(1499, 500)).toBeNull()
    expect(offerOf({ summary: null }, [])).toBeNull()
  })

  it("takes off the price of the pieces that are asked back and aren't here yet, as it was paid", () => {
    const asked = (return_requested_total: number) => ({ return_requested_total })
    // Two pieces at ₹1,349.10 after a discount are asked back, and one of them is here.
    expect(offerOf(sums(-2698.2), [asked(1349.1), asked(0), {}])).toEqual({
      ...{ offered: 269_820, before: 0, away: 134_910, left: 134_910 },
    })
    // Neither is here, and then both.
    expect(offerOf(sums(-2698.2), [asked(2698.2)])).toMatchObject({ left: 0 })
    expect(offerOf(sums(-2698.2), [asked(0)])).toBeNull()
    // ₹500 went back for one before it was asked back.
    expect(offerOf(sums(-2698.2, 500), [asked(1349.1)])).toMatchObject({ left: 84_910 })
  })

  // ADR 0194: ₹874.125 goes back as ₹874.13, and Medusa writes the rest as money nothing was owed for.
  it("is nothing for what the rounding of a refund to whole paise leaves", () => {
    expect(offer(-874.12, 0.005)).toBeNull()
    expect(offer(-874.12, 0.005, 0.0033, 0.005)).toBeNull()
    expect(offer(-874.12, 0.005, 500)).toEqual({
      ...{ offered: 87_412, before: 50_000, away: 0, left: 37_412 },
    })
  })

  // ADR 0191: ₹200 went back before a piece came back, and the piece's own refund, of ₹800, took them in.
  it("leaves out what a later refund turned out to be for", () => {
    expect(offer(-1000, 200, -200)).toBeNull()
    expect(offer(-1000, 200, -200, 300)).toMatchObject({ before: 30_000, left: 70_000 })
    expect(offer(-1000, 200, -500)).toBeNull()
  })

  // Of three at ₹4,397 two are asked back, and one of them is here: Admin's own third is owed.
  it("rounds what is left once, so the price of a piece that is here is never a paisa too much", () => {
    const third = 4397 / 3
    expect(offerOf(sums(-2 * third), [{ return_requested_total: third }])).toEqual({
      ...{ offered: 293_133, before: 0, away: 146_567, left: 146_567 },
    })
  })
})
