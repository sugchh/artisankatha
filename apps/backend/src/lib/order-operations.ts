import {
  PAYMENT_PROVIDER_IDS,
  needsEwayBill,
  paise,
  readOrderMeta,
  toPaise,
  type OrderOperationsDTO,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../modules/invoicing"
import {
  issuedCreditNote,
  readOrderCreditNotes,
  readOrderInvoices,
} from "../modules/invoicing/document"
import type InvoicingModuleService from "../modules/invoicing/service"
import {
  PARCEL_FULFILMENT_FIELDS,
  PARCEL_SHIPMENT_FIELDS,
  awbOf,
  consignmentPaise,
  currentParcel,
  fulfilledOutside,
  fulfilmentFacts,
  parcelPreset,
  type FulfilmentRow,
  type ParcelShipmentRow,
  type VariantMeasures,
} from "../modules/logistics/shipping"
import { lastStatusOf } from "../modules/logistics/tracking"
import { razorpayAccount } from "../modules/razorpay/account"
import { readRecordedPayment, recordedRefunds } from "../modules/razorpay/payments"
import { now } from "./clock"
import { iso, isoOrNull } from "./dates"
import { REFUND_ORDER_FIELDS } from "./order-refunds"
import { piecesToReceive } from "./parcel-back"
import {
  PAYMENT_METHOD_FIELDS,
  isPaidOnline,
  leftToGiveBack,
  payingPayments,
  paymentMethodOf,
  type MethodPayment,
  type PaidOrder,
} from "./order-view"
import { PIECES_FIELDS, isHalfSent, type PieceLine, type PieceParcel } from "./parcel-pieces"
import {
  failedRefunds,
  failureOf,
  isCancelled,
  isStillLookedAt,
  type RefundOrder,
  type RefundPayment,
  type RefundRow,
} from "./refund-work"
import { isTold, readWaiting, unsentOf } from "./waiting-refunds"

// What the Order operations widget shows of an order (ADR 0141), shaped once into the shared DTO
// that GET and POST /admin/orders/:id/shipments answer: when it was cancelled, how it was paid and
// refunded, each refund as Razorpay holds it now, those that it failed and that wait for the operator's
// press (ADR 0199), those that never reached it (ADR 0200), the delivery promise, the phone confirmation,
// the invoice and its credit notes, oldest first (ADR 0144), the current shipment's stage while its
// steps are unfinished and then its fulfilment's label, AWB and dates, the courier's last status
// (ADR 0143), what Create shipment would do, the parcel summed from the variants, and whether the
// consignment waits for an e-way bill. It belongs to no module, as the order view doesn't: one
// Query read of the order and one of its shipments, its refunds that wait through the refunds module,
// its invoice and its credit notes through the invoicing module (ADR 0140), and one read of Razorpay
// for each refunded Razorpay payment.

const ORDER_FIELDS = [
  "id",
  "display_id",
  "status",
  "canceled_at",
  "total",
  ...PIECES_FIELDS,
  "items.variant.weight",
  "items.variant.length",
  "items.variant.width",
  "items.variant.height",
  ...PAYMENT_METHOD_FIELDS,
  ...REFUND_ORDER_FIELDS,
  ...PARCEL_FULFILMENT_FIELDS,
] as const

/** The order as ORDER_FIELDS reads it: Query answers it untyped, so the read names what it reads. */
type OrderRow = PaidOrder<
  RefundPayment & MethodPayment & Readonly<{ refunds: readonly (RefundRow | null)[] }>
> &
  Pick<RefundOrder, "status" | "canceled_at" | "transactions"> &
  Readonly<{
    display_id: unknown
    total: unknown
    items?:
      | readonly (
          (PieceLine & { variant?: (PieceLine["variant"] & VariantMeasures) | null }) | null
        )[]
      | null
    fulfillments?: readonly ((FulfilmentRow & PieceParcel) | null)[] | null
  }>

/** The order's operations, or null when there is no such order. */
export async function readOrderOperations(
  scope: MedusaContainer,
  orderId: string
): Promise<OrderOperationsDTO | null> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const invoicing = scope.resolve<InvoicingModuleService>(INVOICING_MODULE)
  const [{ data: orders }, { data: shipmentRows }, [invoice], creditNoteRows, listed] =
    await Promise.all([
      query.graph({ entity: "order", fields: [...ORDER_FIELDS], filters: { id: orderId } }),
      query.graph({
        entity: "shipment",
        fields: [...PARCEL_SHIPMENT_FIELDS],
        filters: { order_id: orderId },
      }),
      readOrderInvoices(invoicing, [orderId]),
      readOrderCreditNotes(invoicing, [orderId]),
      readWaiting(scope, orderId),
    ])
  const order = orders[0] as OrderRow | undefined
  if (!order) return null
  const shipments = shipmentRows as ParcelShipmentRow[]
  // A broken note is left out of the list with a line for the operator, so the widget still opens.
  const creditNotes = creditNoteRows.flatMap((row) => {
    const note = issuedCreditNote(row)
    if (note) return [note]
    scope
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`credit note skipped: not an issued note with its snapshot number=${row.number}`)
    return []
  })

  const meta = readOrderMeta(order.metadata)
  const method = paymentMethodOf(order)
  const payments = payingPayments(order).filter(
    (payment) => payment.provider_id === PAYMENT_PROVIDER_IDS[method]
  )
  // The store's Razorpay account once for every payment, or none while the backend has no keys.
  const account = razorpayAccount() ?? null
  const recorded = await Promise.all(
    payments.map((payment) => readRecordedPayment(payment.data, account))
  )
  // By what Razorpay says now, so that one shows before the store's own next look.
  const failed = payments.flatMap(({ data, refunds }, at) => {
    const rows = refunds.flatMap((refund) => refund ?? [])
    const { refunds: shown } = recorded[at]!
    const now = recordedRefunds(data).map((entry, index) => ({
      ...entry,
      status: shown[index]!.status,
    }))
    return failedRefunds(order, rows, now).map((refund) => {
      const failedId = failureOf(refund.row, now)
      return { ...refund, listed: listed.find(({ failed_id }) => failed_id === failedId) }
    })
  })
  // Cash and what was marked as paid are the operator's to send (ADR 0191), so they aren't in it.
  const owed = isCancelled(order) && isPaidOnline(order) ? leftToGiveBack(order) : paise(0)
  const unsent = payments
    .flatMap((payment) => unsentOf(order, payment, listed))
    .filter(({ one }) => !one.dismissed_at)
  const fulfilments = (order.fulfillments ?? []).flatMap((fulfilment) =>
    fulfilment ? [fulfilment] : []
  )
  const { current, shipment, fulfilment } = currentParcel(shipments, fulfilments)
  const label = fulfilment?.labels?.[0]
  const pieces = await piecesToReceive(scope, orderId, shipments)

  return {
    display_id: Number(order.display_id),
    cancelled_at: isoOrNull(order.canceled_at),
    payment: {
      method,
      attempt_id: meta?.attempt_id ?? null,
      razorpay_payment_id:
        method === "razorpay"
          ? (recorded.find((payment) => payment.payment_id)?.payment_id ?? null)
          : null,
      refunds: recorded.flatMap((payment) => payment.refunds),
    },
    ...(owed > 0 && {
      still_to_refund: {
        amount_paise: owed,
        // Each look of the job gives back what it can, also one for a refund that waits for the operator.
        tries_again: isStillLookedAt(order, now()) || listed.some(isTold),
      },
    }),
    ...(failed.length > 0 && {
      failed_refunds: failed.map(({ row, left, beside, listed }) => ({
        id: row.id,
        amount_paise: left,
        ...(beside !== undefined && { beside_paise: beside }),
        ...(listed?.dismissed_at && { dismissed_at: iso(listed.dismissed_at) }),
      })),
    }),
    ...(unsent.length > 0 && {
      unsent_refunds: unsent.map(({ one, byHand }) => ({
        id: one.refund_id,
        amount_paise: paise(one.amount_paise),
        asked_at: iso(one.asked_at),
        ...(byHand.length > 0 && { beside_paise: [...byHand] }),
      })),
    }),
    promise: meta?.promise ?? null,
    cod_confirmed_at: meta?.cod_confirmed_at ?? null,
    cod_confirmation_required: method === "cod" && !meta?.cod_confirmed_at,
    invoice: invoice
      ? { number: invoice.number, issued_at: iso(invoice.issued_at), status: invoice.status }
      : null,
    credit_notes: creditNotes.map((note) => ({
      number: note.number,
      issued_at: iso(note.issued_at),
      reason: note.reason,
      total_paise: note.totals.total_paise,
    })),
    shipment: shipment
      ? {
          stage: shipment.stage,
          reference: shipment.sr_order_ref,
          awb: shipment.awb,
          ewaybill_no: shipment.ewaybill_no,
          last_error: shipment.last_error,
          last_status: lastStatusOf(shipment),
        }
      : null,
    fulfilment: fulfilment
      ? {
          awb: awbOf(fulfilment),
          tracking_url: label?.tracking_url ?? null,
          label_url: label?.label_url ?? null,
          shipped_at: isoOrNull(fulfilment.shipped_at),
          delivered_at: isoOrNull(fulfilment.delivered_at),
        }
      : null,
    // Nothing for a cancelled or shipped order, one fulfilled in Admin outside Create shipment, or
    // one returned to origin. A parcel the courier cancelled may be shipped again, and one that a run
    // left before its order said that its pieces went is to go on with (ADR 0192).
    action:
      order.status === "canceled" ||
      (fulfilment && !isHalfSent(order)) ||
      current.outcome?.stage === "rto" ||
      fulfilledOutside(shipments, fulfilments.map(fulfilmentFacts))
        ? null
        : current.row
          ? "resume"
          : "create",
    ...(pieces > 0 && { came_back: { pieces } }),
    parcel: parcelPreset(
      (order.items ?? []).flatMap((item) =>
        item ? [{ quantity: Number(item.detail?.quantity), variant: item.variant ?? null }] : []
      )
    ),
    ewaybill_required: needsEwayBill(
      consignmentPaise(invoice ?? null, toPaise(Number(order.total)))
    ),
  }
}
