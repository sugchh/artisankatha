import { formatINR, paise, toPaise, type Paise, type PaymentProvider } from "@artisankatha/shared"
import { RefundStatus } from "@medusajs/framework/utils"

// The money of a parcel (ADR 0171), said once: what the courier collects at the door, plus what the
// store holds for the order, is what the order comes to. Create shipment and Resume shipment refuse
// an order of which that isn't true, before anything is written, issued or booked, with both amounts
// in the operator's words. An edit, a refund, Capture payment and Mark as paid can each part the two.

/** The amount of a row, in rupees as Query hands Medusa's BigNumber. */
type AmountRow = Readonly<{ amount?: unknown }>
type Rows<Row> = readonly (Row | null)[] | null

/** A payment as what the store holds of it is read. */
export type HeldPayment = Readonly<{
  captures?: Rows<AmountRow>
  refunds?: Rows<AmountRow & Readonly<{ status?: string | null }>>
}>

/** What `heldPaise` reads of an order's payments, for Query. */
export const HELD_FIELDS = [
  "payment_collections.payments.captures.amount",
  "payment_collections.payments.refunds.amount",
  "payment_collections.payments.refunds.status",
] as const

/**
 * What the store holds of the payments that paid for an order (`payingPayments`): what was captured
 * of them, less what went back, rounded to paise once. It goes by the payments' own rows and not by
 * the order's transactions, which a crash can leave short of one. A refund that is still under way may
 * have gone, so it counts as gone. What a cancelled order still owes is counted the other way
 * (`leftOf`, lib/refunds-owed.ts): there a refund that may not have gone is still to give.
 */
export function heldPaise(payments: readonly HeldPayment[]): Paise {
  const sum = (rows: Rows<AmountRow> | undefined) =>
    (rows ?? []).reduce((total, row) => total + Number(row?.amount ?? 0), 0)
  const held = payments.reduce((total, { captures, refunds }) => {
    const gone = (refunds ?? []).filter((refund) => refund?.status !== RefundStatus.FAILED)
    return total + sum(captures) - sum(gone)
  }, 0)
  return toPaise(held)
}

/** What was asked back of an order's payments that nobody has answered for yet (ADR 0170). */
export function waitingPaise(payments: readonly HeldPayment[]): Paise {
  const waiting = payments
    .flatMap(({ refunds }) => refunds ?? [])
    .filter((refund) => refund?.status === RefundStatus.PENDING)
  return toPaise(waiting.reduce((total, refund) => total + Number(refund?.amount ?? 0), 0))
}

/** What the courier collects at the door: the whole of a cash order's invoice, and nothing else. */
export function collectedPaise(method: PaymentProvider, invoiced: Paise): Paise {
  return method === "cod" ? invoiced : paise(0)
}

/** A parcel and its order, as the rule reads them. */
export type ParcelMoney = Readonly<{
  display_id: number
  payment_method: PaymentProvider
  /** What the order comes to: its pieces and its delivery, less what was given back for goodwill. */
  order_paise: Paise
  /** The delivery's part of it. */
  delivery_paise: Paise
  /** What refunds took off it that nothing was owed for (Medusa's credit lines). */
  credited_paise: Paise
  /** What the courier collects at the door. */
  collects_paise: Paise
  /** What the store holds for it. */
  held_paise: Paise
  /** What was asked back and may be with the store still, which `held_paise` leaves out. */
  waiting_paise: Paise
}>

/** Medusa keeps fractions of a paisa that a discount leaves, so two sums can round a paisa apart. */
const ROUNDING_PAISE = 1

/** Whether two amounts are the same money, a paisa of rounding aside. */
export const sameMoney = (a: number, b: number) => Math.abs(a - b) <= ROUNDING_PAISE

/**
 * Whether nothing is left of the price of an order's pieces, since refunds took it, whether or not the
 * delivery went back too. A paisa that the rounding of a refund left is no price (ADR 0173). One that a
 * promotion made free had no refund.
 */
export const isRefundedWhole = ({
  credited_paise,
  order_paise,
  delivery_paise,
}: Pick<ParcelMoney, "credited_paise" | "order_paise" | "delivery_paise">) =>
  credited_paise > 0 && order_paise <= delivery_paise + ROUNDING_PAISE

const GUIDE = "“An order that Create shipment refuses” in deploy/README.md says what to do."

/** Why the order's parcel may not leave, in the operator's words, or null when it may. */
export function parcelRefusal(money: ParcelMoney): string | null {
  const { display_id, order_paise, collects_paise, held_paise } = money
  const refundedFirst = money.credited_paise > 0
  if (sameMoney(collects_paise + held_paise, order_paise)) {
    return isRefundedWhole(money)
      ? `Order #${display_id} was refunded, and a refunded order is not shipped`
      : null
  }
  if (money.waiting_paise > 0) {
    return `Order #${display_id} has a refund of ${formatINR(money.waiting_paise)} that Razorpay hasn't answered for yet, so it isn't shipped now. The store finds out by itself, usually within 15 minutes. Create the shipment then.`
  }
  const comesTo = `Order #${display_id} comes to ${formatINR(order_paise)}`
  const holds = `the store holds ${formatINR(held_paise)} for it`
  if (money.payment_method === "cod") {
    return `${comesTo}. The courier would collect ${formatINR(collects_paise)}, and ${holds} already, so it isn't shipped. ${GUIDE}`
  }
  if (held_paise > order_paise) {
    // A refund made before the edit it was for comes off the order twice: the guide has that one.
    if (refundedFirst) return `${comesTo}, and ${holds}, so it isn't shipped. ${GUIDE}`
    const over = formatINR(paise(held_paise - order_paise))
    return `${comesTo}, and ${holds}. Refund the shopper ${over} in Admin, then create the shipment.`
  }
  const short = formatINR(paise(order_paise - held_paise))
  return `${comesTo}, and ${holds}. The courier collects nothing for an order paid online, so ${short} would never be paid, and it isn't shipped. ${GUIDE}`
}
