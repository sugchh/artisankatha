import { MedusaError } from "@medusajs/framework/utils"

import type { CreditNoteReason } from "./models/tax-document"
import type InvoicingModuleService from "./service"
import type { DocumentTotals, InvoiceLine, InvoiceSnapshot, TaxedLine } from "./snapshot"

// A tax document's row and what it prints (ADR 0140): an order's invoice as the order view, the
// issue step and the account's download read it, and the invoice the PDF draws from its row. The
// credit note's shapes are here too, as the table holds them, for slice 67 to issue.

/** The row as the generated service answers it. */
export type TaxDocumentRow = Awaited<ReturnType<InvoicingModuleService["listTaxDocuments"]>>[number]

/** The statuses of an invoice that stands on its order: issued, or cancelled with the order. */
const ORDER_INVOICE_STATUSES = ["issued", "cancelled"] as const

/** An order's invoice: an issued or cancelled invoice row, with its order. */
export type OrderInvoice = TaxDocumentRow &
  Readonly<{ order_id: string; status: (typeof ORDER_INVOICE_STATUSES)[number] }>

const isOrderInvoice = (row: TaxDocumentRow): row is OrderInvoice =>
  row.order_id !== null && ORDER_INVOICE_STATUSES.some((status) => status === row.status)

/**
 * The invoice of each of these orders that has one, in one read. An order has one invoice at most,
 * and a `skipped` row is a number with no order.
 */
export async function readOrderInvoices(
  invoicing: InvoicingModuleService,
  orderIds: readonly string[]
): Promise<OrderInvoice[]> {
  if (orderIds.length === 0) return []
  const rows = await invoicing.listTaxDocuments({
    order_id: [...orderIds],
    kind: "invoice",
    status: [...ORDER_INVOICE_STATUSES],
  })
  return rows.filter(isOrderInvoice)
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

/** "AK-26-27-000123.pdf": a document's PDF named after its number. */
export const documentFileName = (number: string) => `${number.replaceAll("/", "-")}.pdf`
