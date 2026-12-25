import { toPaise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../modules/invoicing"
import {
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
  type OrderInvoice,
  type TaxDocumentRow,
} from "../modules/invoicing/document"
import type InvoicingModuleService from "../modules/invoicing/service"
import { cancelInvoiceWorkflow } from "../workflows/invoicing/cancel-invoice"
import { issueCreditNoteWorkflow } from "../workflows/invoicing/issue-credit-note"
import { isLockHeld, workUnderLock, type LockedRun } from "./locks"
import { paidForOrder, paymentRows } from "./order-view"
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

/**
 * The lock every correction of one order runs under: how long one waits for it, and how long a dead
 * run's lasts.
 */
const ORDER_LOCK = { timeout: 60, expire: 60 } as const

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

  const lock = { key: `tax:${orderId}`, ...ORDER_LOCK }
  const work = { name: "tax corrections", ids: { order_id: orderId } }
  const { done, failures } = await workUnderLock(container, lock, work, run, correctAll).catch(
    (cause: unknown) => {
      // The order's lock or its facts, before any correction could run.
      failed("unknown", cause)
      throw cause
    }
  )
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

/** A payment as the rule reads it: its captures, and its refunds with their standing. */
type PaymentFacts = Readonly<{
  captures?: Many<Readonly<{ id: string }>>
  refunds?: Many<
    Readonly<{ id: string; amount: unknown; status: string; created_at: Date | string }>
  >
}>

/** The order as the rule reads it. */
type OrderRow = Readonly<{
  id: string
  created_at: Date | string
  canceled_at?: Date | string | null
  fulfillments?: Many<Readonly<{ shipped_at?: Date | string | null }>>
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

/**
 * What the rule reads of each of these orders: when it was cancelled, whether it shipped, its
 * payments' captures and refunds, its received returns and its tax documents. The reads are the same
 * few however many orders there are. An order that has gone is left out.
 */
export async function readOrderTaxes(
  container: MedusaContainer,
  orderIds: readonly string[]
): Promise<OrderTaxes[]> {
  if (orderIds.length === 0) return []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
  const [{ data: orders }, { data: returns }, invoices, notes] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        "id",
        "created_at",
        "canceled_at",
        "fulfillments.shipped_at",
        "payment_collections.payments.captures.id",
        "payment_collections.payments.refunds.id",
        "payment_collections.payments.refunds.amount",
        "payment_collections.payments.refunds.status",
        "payment_collections.payments.refunds.created_at",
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
    readOrderInvoices(invoicing, orderIds),
    readOrderCreditNotes(invoicing, orderIds),
  ])
  return (orders as unknown as readonly OrderRow[]).map((order) => {
    const ofOrder = (row: Readonly<{ order_id: string | null }>) => row.order_id === order.id
    return taxesOf(
      order,
      (returns as unknown as readonly ReturnRow[]).filter(ofOrder),
      invoices.find(ofOrder),
      notes.filter(ofOrder)
    )
  })
}

function taxesOf(
  order: OrderRow,
  returns: readonly ReturnRow[],
  invoice: OrderInvoice | undefined,
  notes: readonly TaxDocumentRow[]
): OrderTaxes {
  // A payment whose order was never made has a refund that asks for no note, and its capture paid for
  // nothing here: an order then placed in cash is unpaid, so its return gets a note of its own.
  const payments = paymentRows(order).filter((payment) => paidForOrder(payment, order.created_at))
  return {
    order_id: order.id,
    // Medusa's cancel sets it with the status, and nothing else does.
    canceled_at: order.canceled_at ? new Date(order.canceled_at) : null,
    shipped: present(order.fulfillments).some((fulfilment) => Boolean(fulfilment.shipped_at)),
    invoice: invoice ? { status: invoice.status, issued_at: new Date(invoice.issued_at) } : null,
    captured: payments.some((payment) => present(payment.captures).length > 0),
    // A refund counts once its provider has made it: Medusa 2.23.1 keeps one `pending` while the
    // provider is asked, and soft-deletes one the provider refused, which Query leaves out. The
    // oldest is answered first, so the notes' numbers follow the refunds.
    refunds: payments
      .flatMap((payment) => present(payment.refunds))
      .filter((refund) => refund.status === "succeeded")
      .map((refund) => ({
        id: refund.id,
        amount_paise: toPaise(Number(refund.amount)),
        created_at: new Date(refund.created_at),
      }))
      .sort((a, b) => a.created_at.getTime() - b.created_at.getTime()),
    returns: returns.flatMap((received) => {
      // Medusa counts a piece received damaged in its `received_quantity` too, and in its
      // `damaged_quantity`: restocked and damaged pieces alike came back.
      const items = present(received.items).flatMap((item) => {
        const quantity = Number(item.received_quantity ?? 0)
        return quantity > 0
          ? [{ item_id: item.item_id, quantity, reason: item.reason?.value ?? null }]
          : []
      })
      // A return is received when its receipt is confirmed, which sets `received_at` once every
      // piece is in; its last change stands in for one that has none.
      const receivedAt = new Date(received.received_at ?? received.updated_at)
      return items.length > 0 ? [{ id: received.id, received_at: receivedAt, items }] : []
    }),
    answered: notes.flatMap((note) => (note.refund_ref ? [note.refund_ref] : [])),
    credited: creditedOf(invoice, notes),
  }
}

/** What the order's invoice charged and its notes took back, or null when a row can't be read. */
function creditedOf(
  invoice: OrderInvoice | undefined,
  notes: readonly TaxDocumentRow[]
): OrderTaxes["credited"] {
  if (!invoice) return null
  try {
    return { invoice: printableInvoice(invoice), earlier: notes.map(earlierCreditNote) }
  } catch {
    return null
  }
}
