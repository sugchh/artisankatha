import { istMonth, toPaise, type ShipmentStage } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ChangeActionType,
  ContainerRegistrationKeys,
  OrderChangeStatus,
  OrderChangeType,
} from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../modules/invoicing"
import {
  invoicedOfReturned,
  refundsToCredit,
  taxCorrections,
  taxTriggers,
  type OrderTaxes,
  type TaxCorrection,
  type TaxFacts,
  type TaxTrigger,
} from "../modules/invoicing/corrections"
import {
  earlierCreditNote,
  printableInvoice,
  readOrderCreditNotes,
  readOrderInvoices,
  type EarlierCreditNote,
  type OrderInvoice,
  type PrintableInvoice,
  type TaxDocumentRow,
} from "../modules/invoicing/document"
import { orderTaxLock } from "../modules/invoicing/numbering"
import type InvoicingModuleService from "../modules/invoicing/service"
import { creditedOff } from "../modules/invoicing/source"
import { cancelInvoiceWorkflow } from "../workflows/invoicing/cancel-invoice"
import { issueCreditNoteWorkflow } from "../workflows/invoicing/issue-credit-note"
import { now } from "./clock"
import { isLockHeld, workUnderLock, type LockedRun } from "./locks"
import { PAID_FOR_ORDER_FIELDS, payingPayments, type OrderOfPayment } from "./order-view"
import { heldPaise, isRefundedWhole } from "./parcel-money"
import { reportFollowUp } from "./report"
import type { Run } from "./tries"

// The invoice-credit-note subscriber's work, and the tax-corrections script's (ADR 0144): the order
// read as the rule needs it, the rule applied (modules/invoicing/corrections.ts), and each
// correction it asks for run as its workflow: the invoice cancelled, or a credit note issued for a
// refund, a return or a cancellation. All of it runs under one lock for the order, so a refund's
// note and a cancellation of the same order never decide from facts the other is changing. Each
// workflow finds what an earlier run already did, so an event handled again changes nothing more.
//
// A correction that fails is `tax_correction_failed` with the order and the correction; the
// corrections after it are still tried, and the first failure is thrown again once they have run, so
// Medusa's event bus tries the subscriber again (ADR 0164). Each failure is logged, and reported once
// no try is left, since a refund without its credit note is a gap in the GST register. An order that
// another run has in hand is no failure, though it throws too. The follow-up job comes back to both
// (ADR 0168), and the operator's own way back is the tax-corrections script.

/** What one correction did. */
export type CorrectionDone =
  | Readonly<{ kind: "cancel_invoice"; invoice: string | null }>
  | Readonly<{ kind: "credit_note"; ref: string; note: string | null; issued: boolean }>

/** Applies the rule to the order for the event; nothing for an order that has gone. */
export async function correctTaxDocuments(
  container: MedusaContainer,
  orderId: string,
  trigger: TaxTrigger,
  run?: Run
): Promise<CorrectionDone[]> {
  return correctUnderLock(container, orderId, () => [trigger], run)
}

/** Applies the rule to the order of a refunded payment; nothing for a payment of no order. */
export async function correctRefundedPayment(
  container: MedusaContainer,
  paymentId: string,
  run?: Run
): Promise<CorrectionDone[]> {
  let orderId: string | null
  try {
    orderId = await orderOfPayment(container, paymentId)
  } catch (cause) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    const ids = { order_id: null, correction: "unknown", payment_id: paymentId }
    reportFollowUp(logger, "tax_correction_failed", ids, cause, run)
    throw cause
  }
  return orderId ? correctTaxDocuments(container, orderId, { event: "refunded" }, run) : []
}

/**
 * Applies the rule to the order for every event it can have had: its cancellation, its refunds and
 * each received return. What an earlier run did stays done, so this issues only what is missing.
 */
export async function correctEveryTaxDocument(
  container: MedusaContainer,
  orderId: string,
  run?: LockedRun
): Promise<CorrectionDone[]> {
  return correctUnderLock(container, orderId, taxTriggers, run)
}

/** A correction's log line, which the script prints too. */
export function correctionLine(done: CorrectionDone): string {
  if (done.kind === "cancel_invoice") {
    return done.invoice ? `invoice ${done.invoice} cancelled` : "no issued invoice to cancel"
  }
  if (!done.note) return `no credit note for ${done.ref}: nothing left to credit`
  return `credit note ${done.note} ${done.issued ? "issued" : "already issued"} for ${done.ref}`
}

async function correctUnderLock(
  container: MedusaContainer,
  orderId: string,
  triggersOf: (facts: TaxFacts) => readonly TaxTrigger[],
  run?: LockedRun
): Promise<CorrectionDone[]> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const failed = (correction: string, cause: unknown) =>
    reportFollowUp(logger, "tax_correction_failed", { order_id: orderId, correction }, cause, run)

  const correctAll = async () => {
    const done: CorrectionDone[] = []
    const failures: unknown[] = []
    const [first] = await readOrderTaxes(container, [orderId])
    if (!first) {
      logger.warn(`tax corrections skipped: order not found order_id=${orderId}`)
      return { done, failures }
    }
    for (const [index, trigger] of triggersOf(first).entries()) {
      // A later event reads the order again: the corrections before it changed what it holds.
      const [again] = index === 0 ? [first] : await readOrderTaxes(container, [orderId])
      for (const correction of taxCorrections(again ?? first, trigger)) {
        try {
          const result = await correct(container, orderId, correction)
          logger.info(`${correctionLine(result)} order_id=${orderId}`)
          done.push(result)
        } catch (cause) {
          failed(correction.kind, cause)
          failures.push(cause)
          // The others number their notes under the same lock, and would each wait as long for it.
          if (isLockHeld(cause)) return { done, failures }
        }
      }
    }
    return { done, failures }
  }

  const work = { name: "tax corrections", ids: { order_id: orderId } }
  const { done, failures } = await workUnderLock(
    container,
    orderTaxLock(orderId),
    work,
    run,
    correctAll
  ).catch((cause: unknown) => {
    // The order's lock or its facts, before any correction could run.
    failed("unknown", cause)
    throw cause
  })
  if (failures.length > 0) throw failures[0]
  return done
}

/** Runs one correction as its workflow. */
async function correct(
  container: MedusaContainer,
  orderId: string,
  correction: TaxCorrection
): Promise<CorrectionDone> {
  if (correction.kind === "cancel_invoice") {
    const { result } = await cancelInvoiceWorkflow(container).run({
      input: { order_id: orderId },
    })
    return { kind: "cancel_invoice", invoice: result?.number ?? null }
  }
  const { result } = await issueCreditNoteWorkflow(container).run({
    input: {
      order_id: orderId,
      ref: correction.ref,
      reason: correction.reason,
      request: correction.request,
    },
  })
  return {
    kind: "credit_note",
    ref: correction.ref,
    note: result.note?.number ?? null,
    issued: result.issued,
  }
}

/** A payment as Query reads it, with its order through the payment collection's link. */
type PaymentOrderRow = Readonly<{
  payment_collection?: Readonly<{ order?: Readonly<{ id: string }> | null }> | null
}>

/** The order of a payment, or none for a payment of no order. */
async function orderOfPayment(
  container: MedusaContainer,
  paymentId: string
): Promise<string | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "payment",
    fields: ["payment_collection.order.id"],
    filters: { id: paymentId },
  })
  // Query's answer is typed only where Medusa generated its types, which a fresh clone and the
  // check don't have, so each read names what it reads.
  const payment = data[0] as unknown as PaymentOrderRow | undefined
  return payment?.payment_collection?.order?.id ?? null
}

type Many<Row> = readonly (Row | null)[] | null | undefined

const present = <Row>(rows: Many<Row>): Row[] =>
  (rows ?? []).filter((row): row is Row => row !== null && row !== undefined)

type CaptureRow = Readonly<{ id: string; amount?: unknown; created_at?: Date | string }>

/** A payment as the rule reads it: its data, its captures, and its refunds with their standing. */
type PaymentFacts = Readonly<{
  data?: unknown
  captures?: Many<CaptureRow>
  refunds?: Many<
    Readonly<{ id: string; amount: unknown; status: string; created_at: Date | string }>
  >
}>

/** The order as the rule reads it. */
type OrderRow = OrderOfPayment &
  Readonly<{
    id: string
    canceled_at?: Date | string | null
    total?: unknown
    shipping_total?: unknown
    credit_lines?: Many<Readonly<{ amount?: unknown }>>
    items?: Many<
      Readonly<{
        detail?: Readonly<{ quantity?: unknown; fulfilled_quantity?: unknown }> | null
      }>
    >
    fulfillments?: Many<
      Readonly<{ shipped_at?: Date | string | null; canceled_at?: Date | string | null }>
    >
    payment_collections?: Many<Readonly<{ payments?: Many<PaymentFacts> }>>
  }>

/** A return as the rule reads it, with its items' quantities and reasons. */
type ReturnRow = Readonly<{
  id: string
  order_id: string
  received_at?: Date | string | null
  updated_at: Date | string
  items?: Many<
    Readonly<{
      item_id: string
      received_quantity?: unknown
      reason?: Readonly<{ value: string }> | null
    }>
  >
}>

/** A go of a return, as Medusa keeps it: the change of the order that its receipt confirmed. */
type ReceiptRow = Readonly<{
  order_id: string
  return_id?: string | null
  actions?: Many<
    Readonly<{
      action: string
      details?: Readonly<{ reference_id?: string; quantity?: unknown }> | null
    }>
  >
}>

/** A parcel that Create shipment began to book. */
type BookedRow = Readonly<{ order_id: string; stage: ShipmentStage }>

/** The receipts of a return, restocked or damaged. */
const RECEIVES: readonly string[] = [
  ChangeActionType.RECEIVE_RETURN_ITEM,
  ChangeActionType.RECEIVE_DAMAGED_RETURN_ITEM,
]

/**
 * What the rule reads of each of these orders: when it was cancelled, whether it shipped, its
 * payments' captures and refunds, its received returns, its parcels and its tax documents. The reads
 * are the same few however many orders there are. An order that has gone is left out.
 */
export async function readOrderTaxes(
  container: MedusaContainer,
  orderIds: readonly string[]
): Promise<OrderTaxes[]> {
  if (orderIds.length === 0) return []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
  const [
    { data: orders },
    { data: returns },
    { data: receipts },
    { data: shipments },
    invoices,
    notes,
  ] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        "id",
        "canceled_at",
        "total",
        "shipping_total",
        "credit_lines.amount",
        "items.detail.quantity",
        "items.detail.fulfilled_quantity",
        "fulfillments.shipped_at",
        "fulfillments.canceled_at",
        ...PAID_FOR_ORDER_FIELDS,
        "payment_collections.payments.captures.id",
        "payment_collections.payments.captures.amount",
        "payment_collections.payments.captures.created_at",
        "payment_collections.payments.refunds.id",
        "payment_collections.payments.refunds.amount",
      ],
      filters: { id: [...orderIds] },
    }),
    // Read on their own: through the order, Query hands a return's items back with nothing but
    // their `item_id`.
    query.graph({
      entity: "return",
      fields: [
        "id",
        "order_id",
        "received_at",
        "updated_at",
        "items.item_id",
        "items.received_quantity",
        "items.reason.value",
      ],
      filters: { order_id: [...orderIds] },
    }),
    query.graph({
      entity: "order_change",
      fields: ["order_id", "return_id", "actions.action", "actions.details"],
      filters: {
        order_id: [...orderIds],
        change_type: OrderChangeType.RETURN_RECEIVE,
        status: OrderChangeStatus.CONFIRMED,
      },
    }),
    query.graph({
      entity: "shipment",
      fields: ["order_id", "stage"],
      filters: { order_id: [...orderIds] },
    }),
    readOrderInvoices(invoicing, orderIds),
    readOrderCreditNotes(invoicing, orderIds),
  ])
  return (orders as unknown as readonly OrderRow[]).map((order) => {
    const ofOrder = (row: Readonly<{ order_id: string | null }>) => row.order_id === order.id
    return taxesOf(
      order,
      (returns as unknown as readonly ReturnRow[]).filter(ofOrder),
      (receipts as unknown as readonly ReceiptRow[]).filter(ofOrder),
      (shipments as unknown as readonly BookedRow[]).filter(ofOrder),
      invoices.find(ofOrder),
      notes.filter(ofOrder)
    )
  })
}

function taxesOf(
  order: OrderRow,
  returns: readonly ReturnRow[],
  receipts: readonly ReceiptRow[],
  shipments: readonly BookedRow[],
  invoice: OrderInvoice | undefined,
  notes: readonly TaxDocumentRow[]
): OrderTaxes {
  const received = receivedOf(returns, receipts)
  // The refund of a payment that another attempt took asks for no note, and its capture paid for
  // nothing here: an order then placed in cash is unpaid, so its return gets a note of its own.
  const payments = payingPayments(order)
  // A refund counts once its provider has made it: Medusa 2.23.1 keeps one `pending` while the
  // provider is asked, and soft-deletes one the provider refused, which Query leaves out. The oldest
  // is answered first, so the notes' numbers follow the refunds.
  const refunds = payments
    .flatMap((payment) => present(payment.refunds))
    .filter((refund) => refund.status === "succeeded")
    .map((refund) => ({
      id: refund.id,
      amount_paise: toPaise(Number(refund.amount)),
      created_at: new Date(refund.created_at),
    }))
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
  // What was paid after the invoice is told apart: it left none of that out.
  const issuedAt = new Date(invoice?.issued_at ?? 0)
  const captures = payments.flatMap((payment) => present(payment.captures))
  const isLater = ({ created_at }: CaptureRow) =>
    created_at !== undefined && new Date(created_at) > issuedAt
  const captured = heldPaise([{ captures: captures.filter((one) => !isLater(one)) }])
  const later = captures.filter(isLater).map(({ amount, created_at }) => ({
    ...{ amount_paise: toPaise(Number(amount ?? 0)), at: new Date(created_at!) },
  }))
  const creditable = (printed: PrintableInvoice) =>
    refundsToCredit(refunds, {
      ...{ captured, later, invoiced: printed.totals.total_paise },
      back: ({ created_at }) => invoicedOfReturned(printed, received, created_at),
    })
  const standing = present(order.fulfillments).some(({ canceled_at }) => !canceled_at)
  return {
    order_id: order.id,
    // Medusa's cancel sets it with the status, and nothing else does.
    canceled_at: order.canceled_at ? new Date(order.canceled_at) : null,
    shipped: present(order.fulfillments).some((fulfilment) => Boolean(fulfilment.shipped_at)),
    to_replace:
      shipments.length > 0 &&
      !standing &&
      isLeftToShip(order) &&
      shipments.every(({ stage }) => stage !== "rto") &&
      notes.length === 0 &&
      istMonth(now()) <= istMonth(issuedAt),
    invoice: invoice ? { status: invoice.status, issued_at: issuedAt } : null,
    captured: payments.some((payment) => present(payment.captures).length > 0),
    // With an invoice that can't be read, each refund is asked for, and the note's own step says why.
    refunds: (invoice && readable(() => creditable(printableInvoice(invoice)))) ?? refunds,
    returns: received,
    answered: notes.flatMap((note) => (note.refund_ref ? [note.refund_ref] : [])),
    pieces_credited: readable(() => piecesOf(notes.map(earlierCreditNote))),
    credited: invoice
      ? readable(() => ({
          invoice: printableInvoice(invoice),
          earlier: notes.map(earlierCreditNote),
        }))
      : null,
  }
}

/**
 * Whether a press of Create shipment would still book something of an order. One whose pieces were all
 * taken out or refunded has no press to come, and so no new invoice either.
 */
function isLeftToShip({ total, shipping_total, credit_lines, items }: OrderRow): boolean {
  const left = present(items).some(
    ({ detail }) => Number(detail?.quantity ?? 0) > Number(detail?.fulfilled_quantity ?? 0)
  )
  const money = {
    order_paise: toPaise(Number(total ?? 0)),
    delivery_paise: toPaise(Number(shipping_total ?? 0)),
    credited_paise: toPaise(creditedOff({ credit_lines })),
  }
  return left && !isRefundedWhole(money)
}

/** The returns that brought pieces back, with how many of each line over every go. */
function receivedOf(
  returns: readonly ReturnRow[],
  receipts: readonly ReceiptRow[]
): OrderTaxes["returns"] {
  return returns.flatMap((received) => {
    // Medusa counts a piece received damaged in its `received_quantity` too, and in its
    // `damaged_quantity`: restocked and damaged pieces alike came back. But it writes the last go's
    // pieces there over those of the goes before (2.23.1), so the goes themselves are added up.
    const items = present(received.items).flatMap((item) => {
      const quantity = Math.max(
        Number(item.received_quantity ?? 0),
        receivedIn(receipts, received.id, item.item_id)
      )
      return quantity > 0
        ? [{ item_id: item.item_id, quantity, reason: item.reason?.value ?? null }]
        : []
    })
    // A return is received when its receipt is confirmed, which sets `received_at` once every
    // piece is in; its last change stands in for one that has none.
    const receivedAt = new Date(received.received_at ?? received.updated_at)
    return items.length > 0 ? [{ id: received.id, received_at: receivedAt, items }] : []
  })
}

/** How many pieces of an order line a return has brought back, over every go of it. */
function receivedIn(receipts: readonly ReceiptRow[], returnId: string, itemId: string): number {
  return receipts
    .filter((receipt) => receipt.return_id === returnId)
    .flatMap(({ actions }) => present(actions))
    .filter(({ action, details }) => RECEIVES.includes(action) && details?.reference_id === itemId)
    .reduce((sum, { details }) => sum + Number(details?.quantity ?? 0), 0)
}

/** The pieces that credit notes took back, by order line. */
function piecesOf(notes: readonly EarlierCreditNote[]): Record<string, number> {
  const pieces: Record<string, number> = {}
  for (const { item_id, quantity } of notes.flatMap(({ lines }) => lines)) {
    pieces[item_id] = (pieces[item_id] ?? 0) + quantity
  }
  return pieces
}

/** What is read of an order's tax documents, or null when a row of them can't be read. */
function readable<Read>(read: () => Read): Read | null {
  try {
    return read()
  } catch {
    return null
  }
}
