import { paise, type CreditNoteReason, type Paise } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import type InvoicingModuleService from "./service"
import type { DocumentTotals, InvoiceLine, InvoiceSnapshot, TaxedLine } from "./snapshot"

// A tax document's row and what it prints (ADR 0140): an order's invoice as the order view, the
// issue step and the account's download read it, and the invoice the PDF draws from its row. A
// credit note (ADR 0144) is issued and printed on its invoice's parties, and the next note of the
// invoice reads what the earlier ones took back. Every reader of a note's columns reads them
// through `issuedCreditNote`. Order operations lists an order's credit notes, and its download
// reads one document of the order, by its number or as the latest, and makes it ready to print.

/** The row as the generated service answers it. */
export type TaxDocumentRow = Awaited<ReturnType<InvoicingModuleService["listTaxDocuments"]>>[number]

/**
 * The statuses of a document that stands: issued, or cancelled and kept under its number. A
 * `skipped` row is a number alone.
 */
export const STANDING_STATUSES = ["issued", "cancelled"] as const

/** An order's invoice: an issued or cancelled invoice row, with its order. */
export type OrderInvoice = TaxDocumentRow &
  Readonly<{ order_id: string; status: (typeof STANDING_STATUSES)[number] }>

const isOrderInvoice = (row: TaxDocumentRow): row is OrderInvoice =>
  row.order_id !== null && STANDING_STATUSES.some((status) => status === row.status)

/**
 * The invoice of each of these orders that has one, in one read: the issued one, or else the latest
 * that was cancelled. An order has one issued invoice at most. One that an edit before its parcel
 * outgrew is cancelled for a new one, and keeps its number (ADR 0192). A `skipped` row is a number
 * with no order.
 */
export async function readOrderInvoices(
  invoicing: InvoicingModuleService,
  orderIds: readonly string[]
): Promise<OrderInvoice[]> {
  if (orderIds.length === 0) return []
  const rows = await invoicing.listTaxDocuments({
    order_id: [...orderIds],
    kind: "invoice",
    status: [...STANDING_STATUSES],
  })
  const invoices = rows.filter(isOrderInvoice)
  return orderIds.flatMap((orderId) => {
    const own = invoices.filter((invoice) => invoice.order_id === orderId)
    const at = (invoice: OrderInvoice) => new Date(invoice.issued_at).getTime()
    const latest = [...own].sort((a, b) => at(b) - at(a) || b.seq - a.seq)
    const standing = latest.find((invoice) => invoice.status === "issued") ?? latest[0]
    return standing ? [standing] : []
  })
}

/** What an order's invoice still charges: its total, less what its credit notes took back. */
export function stillInvoiced(invoice: TaxDocumentRow, notes: readonly TaxDocumentRow[]): Paise {
  const back = notes.reduce((sum, note) => sum + (note.totals?.total_paise ?? 0), 0)
  return paise(printableInvoice(invoice).totals.total_paise - back)
}

/** A line a credit note takes back: a taxed line of the invoice's order line. */
export type CreditNoteLine = TaxedLine & Readonly<{ item_id: string }>

/** What a credit note takes back: its lines, its delivery and its totals. */
export type CreditNoteSnapshot = Readonly<{
  lines: readonly CreditNoteLine[]
  shipping: TaxedLine | null
  totals: DocumentTotals
}>

/** An earlier credit note of the same invoice, as the next note reads it. */
export type EarlierCreditNote = Pick<CreditNoteSnapshot, "lines" | "shipping">

/** An issued credit note's row with its snapshot: its invoice, why, and what it takes back. */
export type IssuedCreditNote = TaxDocumentRow &
  CreditNoteSnapshot &
  Readonly<{ kind: "credit_note"; status: "issued"; invoice_id: string; reason: CreditNoteReason }>

/**
 * A row read as an issued credit note with its snapshot, or null for a row that isn't one. The
 * table can't hold a credit note's columns to their kind, so each reader decides what a broken
 * note means: the PDF and the next note refuse it, and Order operations leaves it out.
 */
export function issuedCreditNote(row: TaxDocumentRow): IssuedCreditNote | null {
  const { invoice_id, reason, lines, totals } = row
  if (
    row.kind !== "credit_note" ||
    row.status !== "issued" ||
    invoice_id === null ||
    reason === null ||
    lines === null ||
    totals === null
  ) {
    return null
  }
  return {
    ...row,
    kind: "credit_note",
    status: "issued",
    invoice_id,
    reason,
    // The table types every document's lines as taxed lines; a credit note's carry their order
    // line, as the issue step wrote them from its snapshot.
    lines: lines as readonly CreditNoteLine[],
    totals,
  }
}

const notACreditNote = (row: Pick<TaxDocumentRow, "number">) =>
  new MedusaError(
    MedusaError.Types.UNEXPECTED_STATE,
    `Tax document ${row.number} is not an issued credit note with its snapshot`
  )

/** What a tax document states beside its lines: the order, the payment, the parties and the place of supply. */
type DocumentParties = Omit<InvoiceSnapshot, "lines" | "shipping" | "totals">

/** An invoice as the PDF prints it: its number, date and standing, and its snapshot. */
export type PrintableInvoice = InvoiceSnapshot &
  Readonly<{ number: string; issued_at: Date; status: OrderInvoice["status"] }>

/** A credit note as the PDF prints it: its number and date, why, the invoice it corrects, that invoice's parties and what it takes back. */
export type PrintableCreditNote = DocumentParties &
  CreditNoteSnapshot &
  Readonly<{
    number: string
    issued_at: Date
    reason: CreditNoteReason
    invoice: Readonly<{ number: string; issued_at: Date }>
  }>

/** The invoice's parties and place of supply, which its credit notes are issued and printed on. */
export function invoiceParties(invoice: PrintableInvoice): DocumentParties {
  const { number, issued_at, status, lines, shipping, totals, ...parties } = invoice
  return parties
}

/**
 * What an issued credit note took back, as the next note of the same invoice reads it. Refuses a
 * broken note, which would leave unknown what the invoice has left.
 */
export function earlierCreditNote(row: TaxDocumentRow): EarlierCreditNote {
  const note = issuedCreditNote(row)
  if (!note) throw notACreditNote(row)
  return { lines: note.lines, shipping: note.shipping }
}

/** The columns of a tax document the PDF reads. */
type PrintableRow = Pick<
  TaxDocumentRow,
  | "kind"
  | "status"
  | "number"
  | "issued_at"
  | "order_display_id"
  | "payment_method"
  | "seller"
  | "buyer"
  | "delivery_address"
  | "place_of_supply_code"
  | "supply_type"
  | "reverse_charge"
  | "lines"
  | "shipping"
  | "totals"
>

/** An invoice row ready to print. Refuses a row that isn't an issued or cancelled invoice with its snapshot. */
export function printableInvoice(row: PrintableRow): PrintableInvoice {
  const {
    kind,
    status,
    order_display_id,
    payment_method,
    seller,
    buyer,
    place_of_supply_code,
    supply_type,
    lines,
    totals,
  } = row
  if (
    kind !== "invoice" ||
    status === "skipped" ||
    order_display_id === null ||
    payment_method === null ||
    seller === null ||
    buyer === null ||
    place_of_supply_code === null ||
    supply_type === null ||
    row.reverse_charge ||
    lines === null ||
    totals === null
  ) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Tax document ${row.number} is not an invoice that can be printed`
    )
  }
  return {
    number: row.number,
    issued_at: new Date(row.issued_at),
    status,
    order_display_id,
    payment_method,
    seller,
    buyer,
    delivery_address: row.delivery_address,
    place_of_supply_code,
    supply_type,
    reverse_charge: false,
    // The table types every document's lines as taxed lines; an invoice's are its pieces', as the
    // issue step wrote them from its snapshot.
    lines: lines as readonly InvoiceLine[],
    shipping: row.shipping,
    totals,
  }
}

/** A credit note ready to print, on the parties of the invoice it corrects, as it was issued. */
function printableCreditNote(note: IssuedCreditNote, invoice: PrintableRow): PrintableCreditNote {
  return {
    ...invoiceParties(printableInvoice(invoice)),
    number: note.number,
    issued_at: new Date(note.issued_at),
    reason: note.reason,
    invoice: { number: invoice.number, issued_at: new Date(invoice.issued_at) },
    lines: note.lines,
    shipping: note.shipping,
    totals: note.totals,
  }
}

/** A tax document ready to print, of either kind. */
export type PrintableDocument =
  | Readonly<{ kind: "invoice"; invoice: PrintableInvoice }>
  | Readonly<{ kind: "credit_note"; note: PrintableCreditNote }>

/**
 * A tax document's row made ready to print: an invoice as it stands, or a credit note with the
 * number and date of the invoice it corrects, read by the note's own `invoice_id`. Refuses a broken
 * credit note, and one whose invoice is missing.
 */
export async function readPrintable(
  invoicing: InvoicingModuleService,
  row: TaxDocumentRow
): Promise<PrintableDocument> {
  if (row.kind === "invoice") return { kind: "invoice", invoice: printableInvoice(row) }
  const note = issuedCreditNote(row)
  if (!note) throw notACreditNote(row)
  const [invoice] = await invoicing.listTaxDocuments({ id: note.invoice_id })
  if (!invoice) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Credit note ${note.number} names no invoice it corrects`
    )
  }
  return { kind: "credit_note", note: printableCreditNote(note, invoice) }
}

/**
 * An order's document of a kind that stands (a `skipped` row is a number with no order): the one
 * of the number given, or else the latest by its date, as a series' sequence starts again each
 * financial year. None when the order has none.
 */
export async function readOrderDocument(
  invoicing: InvoicingModuleService,
  orderId: string,
  kind: TaxDocumentRow["kind"],
  number?: string
): Promise<TaxDocumentRow | null> {
  const [row] = await invoicing.listTaxDocuments(
    { order_id: orderId, kind, status: [...STANDING_STATUSES], ...(number ? { number } : {}) },
    { order: { issued_at: "DESC", seq: "DESC" }, take: 1 }
  )
  return row ?? null
}

/** These orders' issued credit notes' rows, oldest first, for `issuedCreditNote` to read. */
export async function readOrderCreditNotes(
  invoicing: InvoicingModuleService,
  orderIds: readonly string[]
): Promise<TaxDocumentRow[]> {
  return invoicing.listTaxDocuments(
    { order_id: [...orderIds], kind: "credit_note", status: "issued" },
    { order: { issued_at: "ASC", seq: "ASC" } }
  )
}

/** "AK-26-27-000123.pdf": a document's PDF named after its number. */
export const documentFileName = (number: string) => `${number.replaceAll("/", "-")}.pdf`
