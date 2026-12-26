import {
  formatINR,
  formatISTClock,
  istDate,
  paise,
  type AttemptEndReason,
  type PaymentAttemptStatus,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, RefundStatus } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import { isRefundStillTried } from "../modules/checkout/reconcile"
import type CheckoutModuleService from "../modules/checkout/service"
import {
  PAGE_SIZE,
  RazorpayError,
  type RazorpayApi,
  type RazorpayPayment,
  type RazorpayRefund,
} from "../modules/razorpay/client"
import { recordedRefunds, type RecordedRefund } from "../modules/razorpay/payments"
import { now } from "./clock"
import type { PaymentCollections } from "./order-view"
import { standingOf, type RefundPayment, type RefundRow } from "./refund-work"

// What Razorpay did since a moment, held against what the store knows of it (ADR 0190). A store whose
// database was brought back from a dump, or rewound, has the rows of that moment, while Razorpay has
// the money of now: payments that no attempt names, and refunds that no order shows. Nothing in the
// database can say what it lacks, so Razorpay is asked for all it did since, and the operator reads
// each difference with its order (scripts/compare-razorpay.ts). It only reads, on both sides. What it
// says names payments, orders and amounts: Razorpay's dashboard has the shopper beside the payment.

/** A payment as Razorpay has it now, with the refunds of it that were made since the moment. */
export type Held = Readonly<{
  payment_id: string
  /** None for a payment made for no order. */
  razorpay_order_id: string | null
  status: RazorpayPayment["status"]
  /** In paise, as what went back of it. */
  amount: number
  given_back: number
  /** In seconds, as Razorpay counts. */
  paid_at: number
  /** Every refund of it, once something went back since the moment, and none before. */
  refunds: readonly HeldRefund[]
}>

/** A refund as Razorpay has it. When it was asked for is known of those since the moment. */
export type HeldRefund = RazorpayRefund & Readonly<{ at: number | null }>

/** What the store knows of a Razorpay order: its attempt, and the order that the attempt became. */
export type StoreRows = Readonly<{
  razorpay_order_id: string
  attempt: Readonly<{
    id: string
    status: PaymentAttemptStatus
    end_reason: AttemptEndReason | null
    /** Whether the job still tries its refund, which Razorpay hasn't taken (ADR 0200). */
    refund_tried?: boolean
  }>
  order: Readonly<{
    id: string
    display_id: number
    cancelled: boolean
    created_at: Date
    /** Its payments by Razorpay, with what the store has of their refunds. */
    payments: readonly Readonly<{
      payment_id: string
      rows: readonly RefundRow[]
      recorded: readonly RecordedRefund[]
    }>[]
  }> | null
}>

/**
 * How Razorpay and the store differ on a payment:
 *
 * - `unknown`: Razorpay has the money, and no order nor attempt of the store's does anything with it.
 * - `only_held`: the same of a payment that Razorpay only authorized, which goes back by itself.
 * - `gone_back`: the order stands, all of its money went back, and this refund isn't on it.
 * - `refund`: a part went back, and this refund isn't on the order.
 * - `second`: a payment beside the one that the order has.
 * - `made_again`: the order was made long after its payment, as the store does with an attempt that
 *   was still open at that moment. It may have been made before, and its parcel sent.
 * - `waits`: the store's own jobs still make its order, or give its money back.
 */
export type DifferenceKind =
  "unknown" | "only_held" | "gone_back" | "refund" | "second" | "made_again" | "waits"

export type Difference = Readonly<{
  kind: DifferenceKind
  held: Held
  order: StoreRows["order"]
  /** The one refund that the order doesn't have, whose own amount the operator writes down. */
  refund: HeldRefund | null
}>

/** An order comes seconds after its payment, or within minutes when the browser was closed. */
const LONG_AFTER_S = 5 * 60

/** Each payment on which Razorpay and the store differ. */
export function differencesOf(
  payments: readonly Held[],
  store: readonly StoreRows[]
): Difference[] {
  return payments.flatMap((held): Difference[] => {
    const rows = store.find(({ razorpay_order_id }) => razorpay_order_id === held.razorpay_order_id)
    const { attempt, order } = rows ?? { attempt: null, order: null }
    const taken = held.status === "captured" || held.status === "refunded"
    if (!taken && held.status !== "authorized") return []
    const left = held.amount - held.given_back
    const is = (kind: DifferenceKind, refund: HeldRefund | null = null) => [
      { kind, held, order, refund },
    ]

    const own = order?.payments.find(({ payment_id }) => payment_id === held.payment_id)
    if (order && (own || order.payments.length === 0)) {
      if (order.cancelled) return left > 0 ? is("waits") : []
      const lacking = lackingRefunds(held, own)
      if (left <= 0) return lacking.flatMap((refund) => is("gone_back", refund))
      const again = order.created_at.getTime() / 1000 - held.paid_at > LONG_AFTER_S
      return [
        ...lacking.flatMap((refund) => is("refund", refund)),
        ...(again ? is("made_again") : []),
      ]
    }
    if (left <= 0) return []
    if (!order && attempt && isOpen(attempt)) return is("waits")
    if (!taken) return is("only_held")
    return is(order ? "second" : "unknown")
  })
}

/**
 * The refunds of a payment that the store doesn't have, each by itself. Which one it has is said once,
 * by the rule that writes the others down (`standingOf`, ADR 0191): amounts added up can't tell, since
 * one that Razorpay failed is on the order and gave nothing back.
 */
function lackingRefunds(
  { amount, refunds }: Held,
  own: NonNullable<StoreRows["order"]>["payments"][number] | undefined
): HeldRefund[] {
  const { unknown } = standingOf(own?.rows ?? [], own?.recorded ?? [], refunds, amount)
  const at = new Map(refunds.map((one) => [one.id, one.at]))
  return unknown.map((one) => ({ ...one, at: at.get(one.id) ?? null }))
}

/** Whether the store's job still comes back to an attempt that made no order (reconcile.ts). */
function isOpen({ status, end_reason, refund_tried = false }: StoreRows["attempt"]): boolean {
  if (status === "expired") return end_reason !== "abandoned"
  return ["active", "settling", "refund_pending"].includes(status) || refund_tried
}

/** The headings, in the order the operator reads them: what each is, and what to do. */
const HEADINGS: Readonly<Record<DifferenceKind, string>> = {
  unknown:
    "MONEY THE STORE DOESN'T KNOW. No order has it, and nothing gives it back. Find its shopper beside the payment in Razorpay's dashboard:",
  only_held:
    "MONEY THAT RAZORPAY ONLY HOLDS, and no order has. It goes back by itself within days. Don't capture it:",
  gone_back: "ORDERS WHOSE MONEY WENT BACK, and that still stand in the store. Don't ship them:",
  refund:
    "REFUNDS THAT THE ORDER DOESN'T SHOW. Press Refund once for a payment, for the amount of one line: every refund of it is written down, and nothing is sent. Don't press again:",
  second: "SECOND PAYMENTS OF AN ORDER. Refund each in Razorpay's dashboard:",
  made_again:
    "ORDERS MADE LONG AFTER THEIR PAYMENT. The parcel may have left before, under another number. Look for the buyer in Shiprocket before you ship:",
  waits:
    "LEFT TO THE STORE, which makes the order or gives the money back by itself. Run this again in an hour:",
}

/** The differences as the operator reads them. */
export function saidOf(differences: readonly Difference[]): string[] {
  if (differences.length === 0) return ["The store and Razorpay agree."]
  return Object.entries(HEADINGS).flatMap(([kind, heading]) => {
    const some = differences.filter((one) => one.kind === kind)
    return some.length === 0 ? [] : [heading, ...some.map((one) => `  ${lineOf(one)}`)]
  })
}

function lineOf({ held, order, refund }: Difference): string {
  const { payment_id, razorpay_order_id, amount, given_back, paid_at } = held
  const rupees = (value: number) => formatINR(paise(value))
  const left = rupees(amount - given_back)
  const whole = rupees(amount)
  const what = given_back > 0 ? `${left} left of ${whole}` : whole
  const paid = `paid ${clock(paid_at)}`
  if (order && refund) {
    const when = refund.at === null ? "" : `, ${clock(refund.at)}`
    return `#${order.display_id}: ${rupees(refund.amount)} went back${when}, refund ${refund.id}, of payment ${payment_id} (${whole})`
  }
  if (order) return `#${order.display_id}: ${what}, ${paid}, payment ${payment_id}`
  const of = razorpay_order_id
    ? `Razorpay order ${razorpay_order_id}`
    : "for no order of the store's"
  return `${payment_id}: ${what}, ${paid}, ${of}`
}

/** A moment as the operator gives one: India's date and time. */
const clock = (seconds: number) => {
  const at = new Date(seconds * 1000)
  return `${istDate(at)} ${formatISTClock(at)}`
}

/** Between two pages, so that a long list doesn't meet Razorpay's limit by itself. */
const PAGE_WAIT_MS = 300
/** After Razorpay was too busy, or didn't answer. Its limit has lasted for seconds (ADR 0191). */
const BUSY_WAITS_MS = [5_000, 20_000, 60_000]

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

type Lists = Pick<RazorpayApi, "paymentsMade" | "refundsMade" | "payment" | "paymentRefunds">

/**
 * Every payment tried between two moments, and every payment of which something went back between
 * them, as Razorpay has each now. The span is the same for every page, so a payment made meanwhile
 * moves none to another page. Nothing is answered when a page can't be had: a part would read as if
 * the rest agreed.
 */
export async function readRazorpaySince(
  api: Lists,
  since: Date,
  until: Date,
  wait: (ms: number) => Promise<void> = pause
): Promise<Held[]> {
  async function read<Answer>(ask: () => Promise<Answer>): Promise<Answer> {
    for (const ms of [...BUSY_WAITS_MS, null]) {
      try {
        return await ask()
      } catch (error) {
        if (!(error instanceof RazorpayError) || error.kind !== "unavailable" || ms === null) {
          const why = error instanceof Error ? error.message : String(error)
          throw new MedusaError(
            MedusaError.Types.UNEXPECTED_STATE,
            `Razorpay couldn't be read, so nothing was compared. Run this again in a few minutes. ${why}`
          )
        }
        await wait(ms)
      }
    }
    throw new Error("unreachable")
  }
  const span = {
    from: Math.floor(since.getTime() / 1000),
    to: Math.ceil(until.getTime() / 1000),
  }
  async function every<Row extends { id: string }>(
    page: (asked: typeof span & { skip: number }) => Promise<Row[]>
  ): Promise<Row[]> {
    const found = new Map<string, Row>()
    for (let skip = 0; ; skip += PAGE_SIZE) {
      const rows = await read(() => page({ ...span, skip }))
      for (const row of rows) found.set(row.id, row)
      if (rows.length < PAGE_SIZE) return [...found.values()]
      await wait(PAGE_WAIT_MS)
    }
  }

  const payments = await every(api.paymentsMade)
  const refunds = await every(api.refundsMade)
  const madeAt = new Map(refunds.map(({ id, created_at }) => [id, created_at]))
  const listed = new Set(payments.map(({ id }) => id))
  // The rule needs all of a payment's refunds, those from before the moment too.
  const refundsOf = new Map<string, HeldRefund[]>()
  for (const id of new Set(refunds.map(({ payment_id }) => payment_id))) {
    if (!listed.has(id)) payments.push(await read(() => api.payment(id)))
    await wait(PAGE_WAIT_MS)
    const all = await read(() => api.paymentRefunds(id))
    refundsOf.set(
      id,
      all.map((one) => ({ ...one, at: madeAt.get(one.id) ?? null }))
    )
    await wait(PAGE_WAIT_MS)
  }
  return payments.map((payment) => ({
    payment_id: payment.id,
    razorpay_order_id: payment.order_id,
    status: payment.status,
    amount: payment.amount,
    given_back: payment.amount_refunded ?? 0,
    paid_at: payment.created_at,
    refunds: refundsOf.get(payment.id) ?? [],
  }))
}

/** How many Razorpay orders one read of the store names. */
const CHUNK = 200

const ATTEMPT_FIELDS = [
  "id",
  "status",
  "end_reason",
  "order_id",
  "razorpay_order_id",
  "refund_id",
  "refund_failing_since",
] as const

/** What the store knows of these Razorpay orders. One that no attempt has isn't answered. */
export async function readStoreRows(
  container: MedusaContainer,
  razorpayOrders: readonly string[]
): Promise<StoreRows[]> {
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const rows: StoreRows[] = []
  for (let from = 0; from < razorpayOrders.length; from += CHUNK) {
    const attempts = await checkout.listPaymentAttempts(
      { razorpay_order_id: razorpayOrders.slice(from, from + CHUNK) },
      { select: [...ATTEMPT_FIELDS], take: CHUNK }
    )
    const ids = attempts.flatMap(({ order_id }) => (order_id ? [order_id] : []))
    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "status",
        "created_at",
        "payment_collections.payments.data",
        "payment_collections.payments.refunds.id",
        "payment_collections.payments.refunds.idempotency_key",
        "payment_collections.payments.refunds.amount",
        "payment_collections.payments.refunds.status",
        "payment_collections.payments.refunds.created_at",
        "payment_collections.payments.refunds.updated_at",
      ],
      filters: { id: ids },
    })
    const orders = data as unknown as OrderRow[]
    for (const attempt of attempts) {
      const { id, status, end_reason, order_id, razorpay_order_id } = attempt
      const order = orders.find((one) => one.id === order_id)
      rows.push({
        razorpay_order_id: String(razorpay_order_id),
        attempt: { id, status, end_reason, refund_tried: isRefundStillTried(attempt, now()) },
        order: order ? orderRowsOf(order) : null,
      })
    }
  }
  return rows
}

/** An order as the read above has it. */
type OrderRow = PaymentCollections<Pick<RefundPayment, "data" | "refunds">> &
  Readonly<{ id: string; display_id: unknown; status: string; created_at: Date | string }>

function orderRowsOf(order: OrderRow): NonNullable<StoreRows["order"]> {
  const payments = (order.payment_collections ?? []).flatMap((one) => one?.payments ?? [])
  return {
    id: order.id,
    display_id: Number(order.display_id),
    cancelled: order.status === "canceled",
    created_at: new Date(order.created_at),
    payments: payments.flatMap((payment) => {
      const { razorpay_payment_id: payment_id } = (payment?.data ?? {}) as Readonly<{
        razorpay_payment_id?: unknown
      }>
      if (!payment || typeof payment_id !== "string") return []
      // One that is still `pending` is the store's own to find out about, and one that was refused went
      // nowhere as far as the store knows (ADR 0191).
      const rows = (payment.refunds ?? []).flatMap((row) =>
        row && row.status !== RefundStatus.FAILED ? [row] : []
      )
      return [{ payment_id, rows, recorded: recordedRefunds(payment.data) }]
    }),
  }
}
