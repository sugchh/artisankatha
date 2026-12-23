import { istMonth, paise, type CreditNoteReason, type Paise } from "@artisankatha/shared"

import {
  creditNoteSnapshot,
  type CreditRequest,
  type CreditedInvoice,
  type ReturnedPieces,
} from "./credit-note"
import type { EarlierCreditNote } from "./document"

// The one rule for an order's GST corrections (ADR 0144), which the invoice-credit-note subscriber
// applies to Medusa's `order.canceled`, `payment.refunded` and `order.return_received`:
//
// - An invoiced order cancelled before any of its goods left (no fulfilment has Medusa's
//   `shipped_at`), in the IST calendar month of its invoice, gets its invoice cancelled, which keeps
//   its number and is counted in the register, and no credit note. Cancelled in a later month, its
//   invoice stays issued, as that month's GSTR-1 may already report it (due on the 11th, and the
//   store can't see when it is filed), and one credit note, reason `cancellation`, takes back what
//   the invoice has left. So does an invoice a credit note already corrects, in any month: a
//   cancelled invoice is reported as no supply, and a note against it would take back tax again.
// - A refund of an invoiced order gets one credit note: reason `rto` when a return received before
//   it came back to origin, `return` for another return received before it, otherwise `refund`.
//   What it credits first is the pieces returned by then. A refund that the invoice already left out,
//   such as one from before it, gets none (`refundsToCredit`). Nor does one from between a parcel that
//   wasn't booked and the next press, which replaces the invoice. A cancelled order's refunds are left to
//   its cancellation, whose note takes back what the invoice has left: a refund's note after it
//   would find nothing left to credit.
// - A received return of an invoiced order nobody paid for (cash on delivery returned to origin,
//   never captured) gets one for what came back, because no refund will follow. A paid order's
//   return waits for its refund. Pieces that come in at a later go of the same return get a note of
//   their own (ADR 0171).
//
// A credit note answers one refund or one return, by its id, or one cancellation, by the order's
// id, and an id already answered is never answered again. A later go of a return is answered by the
// return's id with how many of its pieces were in by then.

/** The return reason of a parcel the courier brought back to the warehouse, which `setup-store` makes (ADR 0143). */
export const RTO_RETURN_REASON = { value: "rto", label: "Returned to origin" } as const

/** A refund that went out: its id, its amount and when it was made. */
export type MadeRefund = Readonly<{ id: string; amount_paise: Paise; created_at: Date }>

/** What the rule reads of an order, as it stands when the event is handled. */
export type TaxFacts = Readonly<{
  /** The order's id, which its cancellation's credit note answers. */
  order_id: string
  /** When the order was cancelled (Medusa's `canceled_at`); null for an order that stands. */
  canceled_at: Date | null
  /** Some fulfilment of the order has left with the courier (Medusa's `shipped_at`). */
  shipped: boolean
  /**
   * Nothing has left, something is left to ship, and the next press of Create shipment writes the order
   * a new invoice, which says what is left of it by then (ADR 0171).
   */
  to_replace?: boolean
  invoice: Readonly<{ status: "issued" | "cancelled"; issued_at: Date }> | null
  /** Some payment that paid for the order was captured. */
  captured: boolean
  /**
   * The refunds of the payments that paid for the order, with when each was made, but for the money
   * that the invoice already left out (`refundsToCredit`).
   */
  refunds: readonly MadeRefund[]
  /** The order's returns with pieces received (restocked or damaged), when each was received and each piece's return reason. */
  returns: readonly Readonly<{
    id: string
    received_at: Date
    items: readonly Readonly<{ item_id: string; quantity: number; reason: string | null }>[]
  }>[]
  /** The refunds, returns and cancellation the order's credit notes already answer. */
  answered: readonly string[]
  /**
   * The pieces those notes took back, by order line. None where a note can't be read, and then no
   * later go of a return is looked for.
   */
  pieces_credited?: ReturnedPieces | null
}>

export type TaxTrigger =
  | Readonly<{ event: "canceled" }>
  | Readonly<{ event: "refunded" }>
  | Readonly<{ event: "return_received"; return_id: string }>

export type TaxCorrection =
  | Readonly<{ kind: "cancel_invoice" }>
  | Readonly<{
      kind: "credit_note"
      /** The refund or the return the note answers, or the cancelled order. */
      ref: string
      reason: CreditNoteReason
      request: CreditRequest
    }>

/** What the event asks of the order's tax documents; nothing when it asks nothing. */
export function taxCorrections(facts: TaxFacts, trigger: TaxTrigger): TaxCorrection[] {
  if (facts.invoice?.status !== "issued") return []
  switch (trigger.event) {
    case "canceled": {
      if (!facts.canceled_at || facts.shipped) return []
      const inItsMonth = istMonth(facts.canceled_at) <= istMonth(facts.invoice.issued_at)
      if (inItsMonth && facts.answered.length === 0) return [{ kind: "cancel_invoice" }]
      return facts.answered.includes(facts.order_id)
        ? []
        : [
            {
              kind: "credit_note",
              ref: facts.order_id,
              reason: "cancellation",
              request: { kind: "cancellation" },
            },
          ]
    }
    case "refunded":
      if (facts.canceled_at || facts.to_replace) return []
      return facts.refunds
        .filter((refund) => !facts.answered.includes(refund.id))
        .map((refund) => {
          const before = facts.returns.filter(
            (received) => received.received_at <= refund.created_at
          )
          const reason: CreditNoteReason = before.some(cameBackToOrigin)
            ? "rto"
            : before.length > 0
              ? "return"
              : "refund"
          return {
            kind: "credit_note",
            ref: refund.id,
            reason,
            request: {
              kind: "refund",
              amount_paise: refund.amount_paise,
              returned: piecesBack(before),
            },
          }
        })
    case "return_received": {
      const received = facts.returns.find((candidate) => candidate.id === trigger.return_id)
      const ref = received && goToCredit(facts, received)
      if (facts.captured || !received || !ref) return []
      return [
        {
          kind: "credit_note",
          ref,
          reason: cameBackToOrigin(received) ? "rto" : "return",
          request: { kind: "unpaid_return", returned: piecesBack(facts.returns) },
        },
      ]
    }
  }
}

/**
 * The refunds of an invoiced order that ask for a credit note, each with the amount it asks for (ADR
 * 0171). An invoice states what its order came to when it was issued. So it leaves out money that had
 * gone back by then, and the difference of an order that was edited down, whose refund can come just
 * after it. A note for that money would take its tax back a second time.
 *
 * What the shopper had paid beyond the invoice when it was issued is the money it left out, and the
 * oldest refunds gave it back. One that gave back more than that is credited for the rest.
 *
 * What they paid after it is a courier's cash for the invoice itself, or a piece that an edit added
 * once the parcel had gone, which no invoice states. So a refund is of the pieces that had come back
 * first, then of money that nothing was invoiced for, and then of the invoice again. One from before
 * such money came is never of it.
 */
export function refundsToCredit(
  refunds: readonly MadeRefund[],
  {
    captured,
    invoiced,
    later = [],
    back = () => paise(0),
  }: Readonly<{
    /** What had been paid by the time of the invoice. */
    captured: Paise
    /** Each payment that came after it, with when. */
    later?: readonly Readonly<{ amount_paise: Paise; at: Date }>[]
    invoiced: Paise
    /** What the invoice says of the pieces that had come back before a refund. */
    back?: (refund: MadeRefund) => Paise
  }>
): MadeRefund[] {
  const oldestFirst = [...refunds].sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
  let leftOut = captured - invoiced
  /** The money that nothing was invoiced for, of what had been paid by the time of a refund. */
  const uninvoicedBy = (instant: Date) =>
    later
      .filter(({ at }) => at <= instant)
      .reduce<number>((sum, { amount_paise }) => sum + amount_paise, captured) -
    Math.max(captured, invoiced)
  let givenOfIt = 0
  let credited = 0
  return oldestFirst.flatMap((refund) => {
    let amount: number = refund.amount_paise
    // A paisa beyond the invoice is a rounding.
    if (leftOut > 1) {
      amount -= Math.min(leftOut, amount)
      leftOut -= refund.amount_paise
    }
    const forPieces = Math.min(amount, Math.max(back(refund) - credited, 0))
    const uninvoiced = uninvoicedBy(refund.created_at) - givenOfIt
    if (uninvoiced > 1) {
      const beyond = Math.min(amount - forPieces, uninvoiced)
      amount -= beyond
      givenOfIt += beyond
    }
    credited += amount
    if (amount === refund.amount_paise) return [refund]
    return amount > 1 ? [{ ...refund, amount_paise: paise(amount) }] : []
  })
}

/** What an invoice says of the pieces that these returns had brought back by an instant. */
export function invoicedOfReturned(
  { lines }: Pick<CreditedInvoice, "lines">,
  returns: TaxFacts["returns"],
  by: Date
): Paise {
  const back = piecesBack(returns.filter(({ received_at }) => received_at <= by))
  return paise(
    lines.reduce((sum, { item_id, quantity, line_total_paise }) => {
      const pieces = Math.min(back[item_id] ?? 0, quantity)
      return sum + Math.round((line_total_paise * pieces) / quantity)
    }, 0)
  )
}

/**
 * What a credit note for the pieces that an unpaid return brought back answers: the return's id at its
 * first go, and at a later one the id with the pieces in by then, `return_01…:2`. None when the notes
 * have taken every piece back that came.
 */
function goToCredit(facts: TaxFacts, received: TaxFacts["returns"][number]): string | null {
  if (!facts.answered.includes(received.id)) return received.id
  const { pieces_credited } = facts
  if (!pieces_credited) return null
  const back = Object.entries(piecesBack(facts.returns))
  if (back.every(([line, pieces]) => pieces <= (pieces_credited[line] ?? 0))) return null
  const pieces = received.items.reduce((sum, { quantity }) => sum + quantity, 0)
  const ref = `${received.id}:${pieces}`
  return facts.answered.includes(ref) ? null : ref
}

/** Every event an order can have had: its cancellation, its refunds and each received return. */
export function taxTriggers(facts: TaxFacts): TaxTrigger[] {
  return [
    ...(facts.canceled_at ? [{ event: "canceled" } as const] : []),
    { event: "refunded" },
    ...facts.returns.map(({ id }) => ({ event: "return_received", return_id: id }) as const),
  ]
}

/** An order's facts, with what its documents hold. */
export type OrderTaxes = TaxFacts &
  Readonly<{
    /** The issued invoice and what its credit notes took back; null when either can't be read. */
    credited: Readonly<{
      invoice: CreditedInvoice
      earlier: readonly EarlierCreditNote[]
    }> | null
  }>

/**
 * The corrections an order's documents still lack, each by the instant of the refund, the return or
 * the cancellation that asks for it. The follow-up job reads from it what no event has done (ADR
 * 0168).
 */
export function correctionsMissing(order: OrderTaxes): Readonly<{ since: Date }>[] {
  const happened = new Map([
    ...(order.canceled_at ? [[order.order_id, order.canceled_at] as const] : []),
    ...order.refunds.map(({ id, created_at }) => [id, created_at] as const),
    ...order.returns.map(({ id, received_at }) => [id, received_at] as const),
  ])
  return taxTriggers(order)
    .flatMap((trigger) => taxCorrections(order, trigger))
    .filter((correction) => correction.kind === "cancel_invoice" || !nothingLeft(order, correction))
    .flatMap((correction) => {
      const ref = correction.kind === "cancel_invoice" ? order.order_id : correction.ref
      // A later go of a return is as old as the return's last change.
      const since = happened.get(ref.split(":")[0]!)
      return since ? [{ since }] : []
    })
}

/**
 * Whether a credit note would have nothing to take back, as for an order refunded in full and then
 * cancelled, so none is ever issued. One the invoice hasn't enough left for, or whose documents
 * can't be read, is still asked for: it fails, and its report says why.
 */
function nothingLeft(
  { credited }: OrderTaxes,
  { request }: Readonly<{ request: CreditRequest }>
): boolean {
  if (!credited) return false
  try {
    return creditNoteSnapshot(credited.invoice, credited.earlier, request) === null
  } catch {
    return false
  }
}

function cameBackToOrigin(received: TaxFacts["returns"][number]): boolean {
  return received.items.some((item) => item.reason === RTO_RETURN_REASON.value)
}

/** The pieces back by order line, over every received return. */
function piecesBack(returns: TaxFacts["returns"]): ReturnedPieces {
  const back: Record<string, number> = {}
  for (const item of returns.flatMap((received) => received.items)) {
    back[item.item_id] = (back[item.item_id] ?? 0) + item.quantity
  }
  return back
}
