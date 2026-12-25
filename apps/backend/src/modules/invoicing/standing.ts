import { formatINR, istMonth, type Paise, type PaymentProvider } from "@artisankatha/shared"

import { sameMoney } from "../../lib/parcel-money"
import { printableInvoice, stillInvoiced, type OrderInvoice, type TaxDocumentRow } from "./document"
import type { PartySnapshot } from "./snapshot"

// Whether an order's invoice still says what the order comes to, as a press of Create shipment or
// Resume shipment finds it (ADR 0192). The operator can edit the order after its invoice, or correct
// its address: between a first press that failed at the courier and Resume, or once its parcel was
// cancelled. No piece has
// left by then, so the invoice is cancelled under its number, as that of an order cancelled before its
// goods left is (ADR 0144), and a new one is issued. Two invoices can't be cancelled so: one of an
// earlier month, which that month's GST return may already report, and one that a credit note answers.

/** The order as its invoice has to state it. */
export type InvoicedOrder = Readonly<{
  display_id: number
  payment_method: PaymentProvider
  order_paise: Paise
  lines: readonly Readonly<{ id: string; quantity: number }>[]
  /** Where its goods go. */
  delivery: PartySnapshot
}>

export type InvoiceStanding =
  /** The invoice states the order, or there is none that stands: the next step issues it. */
  | Readonly<{ kind: "stands" }>
  /** The invoice is to be cancelled for a new one. */
  | Readonly<{ kind: "outgrown"; invoice_id: string }>
  /** It would have to be, and can't. */
  | Readonly<{ kind: "refused"; why: string }>

export function invoiceStanding(
  row: OrderInvoice | null,
  notes: readonly TaxDocumentRow[],
  order: InvoicedOrder,
  now: Date
): InvoiceStanding {
  if (row?.status !== "issued") return { kind: "stands" }
  const invoice = printableInvoice(row)
  const quantities = new Map(invoice.lines.map((line) => [line.item_id, line.quantity]))
  const samePieces =
    quantities.size === order.lines.length &&
    order.lines.every(({ id, quantity }) => quantities.get(id) === quantity)
  const invoiced = stillInvoiced(row, notes)
  const states =
    invoice.payment_method === order.payment_method &&
    sameMoney(invoiced, order.order_paise) &&
    // What a note took back of the pieces, it says in money: their count stays the invoice's.
    (samePieces || notes.length > 0)
  const to = invoice.delivery_address ?? invoice.buyer
  if (states && sameParty(to, order.delivery)) return { kind: "stands" }

  const thisMonth = istMonth(now) <= istMonth(new Date(row.issued_at))
  if (thisMonth && notes.length === 0) return { kind: "outgrown", invoice_id: row.id }
  const reason =
    notes.length > 0 ? "a credit note already answers it" : "it was issued in an earlier month"
  if (states) {
    // Inside one state its tax and its place of supply are right, and it names the address of then.
    if (to.state_code === order.delivery.state_code) return { kind: "stands" }
    return {
      kind: "refused",
      why: `Order #${order.display_id} goes to ${order.delivery.state_name}, and its invoice ${row.number} says ${to.state_name}. The invoice can't be replaced, since ${reason}. Cancel the order, and have the shopper order again.`,
    }
  }
  return {
    kind: "refused",
    why: `Order #${order.display_id} comes to ${formatINR(order.order_paise)}, and its invoice ${row.number} says ${formatINR(invoiced)}. The invoice can't be replaced, since ${reason}. Cancel the order, and have the shopper order again.`,
  }
}

function sameParty(a: PartySnapshot, b: PartySnapshot): boolean {
  const said = ({ name, address_lines, phone, state_code }: PartySnapshot) =>
    [name, ...address_lines, phone, state_code].join("\n")
  return said(a) === said(b)
}
