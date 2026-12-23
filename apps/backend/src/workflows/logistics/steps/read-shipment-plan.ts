import {
  formatINR,
  paise,
  readOrderMeta,
  toPaise,
  type AddressLike,
  type Paise,
  type PaymentProvider,
} from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { config } from "../../../config/env"
import { isCancelling } from "../../../lib/cancelling-orders"
import { now } from "../../../lib/clock"
import { A_REFUND, openChangeOf } from "../../../lib/open-changes"
import { piecesOf } from "../../../lib/parcel-outgrown"
import {
  PAYMENT_METHOD_FIELDS,
  addressFields,
  orderAddress,
  payingPayments,
  paymentMethodOf,
} from "../../../lib/order-view"
import {
  HELD_FIELDS,
  collectedPaise,
  heldPaise,
  parcelRefusal,
  waitingPaise,
  type ParcelMoney,
} from "../../../lib/parcel-money"
import { goneAtRazorpay, type RazorpayHeldPayment } from "../../../lib/razorpay-holds"
import { refundsNotRecorded, type RefundOrder } from "../../../lib/refund-work"
import { amountOf } from "../../../lib/refunds-owed"
import { notesToIssue, refundsToWrite } from "../../../lib/shipment-refusals"
import { readUnreserved } from "../../../lib/unreserved"
import { INVOICING_MODULE } from "../../../modules/invoicing"
import { readOrderCreditNotes, readOrderInvoices } from "../../../modules/invoicing/document"
import type InvoicingModuleService from "../../../modules/invoicing/service"
import { deliveryParty, invoiceSnapshot } from "../../../modules/invoicing/snapshot"
import { creditedOff, readInvoiceSource } from "../../../modules/invoicing/source"
import { invoiceStanding } from "../../../modules/invoicing/standing"
import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import type { ShipmentRow } from "../../../modules/logistics/service"
import {
  addressKey,
  courierBookingRefusal,
  currentShipment,
  fulfilledOutside,
  fulfilmentFacts,
  shipmentReference,
} from "../../../modules/logistics/shipping"
import { RazorpayError } from "../../../modules/razorpay/client"
import { ShiprocketError, shiprocketClient } from "../../../modules/shiprocket/client"

export type ReadShipmentPlanInput = { order_id: string }

/** What a press of Create shipment works from: the order, and the shipment it resumes or the reference a new one takes. */
export type ShipmentPlan = {
  order_id: string
  display_id: number
  placed_at: string
  email: string
  /** The order's total: the consignment's value until the invoice states it. */
  total_paise: Paise
  payment_method: PaymentProvider
  /** The order's money as its parcel's rule reads it, before what the courier collects is known. */
  money: Omit<ParcelMoney, "collects_paise">
  /** The order's metadata as it stands, which the phone confirmation is added to. */
  metadata: Record<string, unknown>
  cod_confirmed_at: string | null
  address: AddressLike
  /** The order's lines with what is still to fulfil. */
  items: { id: string; quantity: number }[]
  /** The shipment to resume, or none, when a new one is created. */
  current: ShipmentRow | null
  /** The issued invoice that no longer says what the order comes to, to cancel for a new one. */
  outgrown_invoice_id: string | null
  /**
   * The unfinished shipment that this press can't go on with, to end for a new one: it was booked from
   * that invoice, or for an address that was corrected since, or Shiprocket has cancelled its order.
   */
  over: ShipmentRow | null
  /** The reference a new shipment takes. */
  reference: string
  /** The one that the shipment after this press's takes. */
  next_reference: string
  /** The current shipment's fulfilment stands: nothing is left to do. */
  shipped: boolean
  /** A standing fulfilment of the current shipment that it never recorded, to record now. */
  unrecorded_fulfillment_id: string | null
}

const ORDER_FIELDS = [
  "id",
  "display_id",
  "status",
  "email",
  "total",
  "shipping_total",
  "credit_lines.amount",
  "items.id",
  // An item's quantities live on its detail. Asked for beside the detail, the item's own
  // `quantity` comes back empty.
  "items.detail.quantity",
  "items.detail.fulfilled_quantity",
  ...addressFields("shipping_address"),
  ...PAYMENT_METHOD_FIELDS,
  ...HELD_FIELDS,
  "payment_collections.payments.id",
  "payment_collections.payments.refunds.id",
  "transactions.reference",
  "transactions.reference_id",
  "transactions.amount",
  "fulfillments.id",
  "fulfillments.canceled_at",
  "fulfillments.data",
] as const

/** An order's line as the plan reads it, typed by hand for a check without generated types. */
type PlanItemRow = Readonly<{
  id: string
  detail?: { quantity?: unknown; fulfilled_quantity?: unknown } | null
}>

/** How many pieces an order's lines have, or how many of them its parcels took. */
const piecesIn = (
  items: readonly (PlanItemRow | null)[] | null | undefined,
  key: "quantity" | "fulfilled_quantity"
) => (items ?? []).reduce((sum, item) => sum + Number(item?.detail?.[key] ?? 0), 0)

/** Refuses the press, in words that Admin shows. */
const refuse = (words: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, words)
}

// The first step of every press of Create shipment (ADR 0141): the order as the shipment needs it,
// and which of its shipment rows the press works on (`currentShipment`).
//
// Everything that can refuse the parcel is asked here, from top to bottom and the cheapest first, while
// nothing is written, issued or booked yet (ADR 0171):
//
//  1. outside production, a press that would book the real Shiprocket;
//  2. an order that is cancelled, or whose cancellation a dead backend left for the job to finish;
//  3. one whose parcel is over: it was fulfilled outside Create shipment, or came back to origin (ADR
//     0143), which the widget offers nothing for but a request straight to the route could ship again;
//  4. one that no payment paid for, such as a half-made order, since nothing says what the courier has
//     to collect (ADR 0168);
//  5. one that Medusa has a change open on, which it writes no fulfilment beside;
//  6. one with a refund that isn't written on it yet, or of which the courier's cash and the store's
//     money don't add up to what it comes to;
//  7. one with a piece that isn't reserved, which the shop may have sold to somebody else (ADR 0172);
//  8. one whose invoice can't be replaced, or couldn't be written;
//  9. one whose money Razorpay itself has given back since, or can't be asked about;
// 10. a courier of a first press that Shiprocket can't be asked about.
//
// Once the parcel is Medusa's, nothing is left to refuse but pieces that an edit added since.
//
// An order edited in Admin since its first press, or since its parcel was cancelled, has outgrown its
// invoice, and the Shiprocket order made from it, and so has one whose address was corrected. Both are
// cancelled for new ones, so the courier goes where the order says, and collects what the shopper is
// told.
export const readShipmentPlanStep = createStep(
  "read-shipment-plan",
  async ({ order_id }: ReadShipmentPlanInput, { container }) => {
    const elsewhere = courierBookingRefusal(
      config.appEnv,
      config.phase === "run" ? config.shiprocket?.apiBaseUrl : undefined
    )
    if (elsewhere) refuse(elsewhere)

    const { data: orders } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: [...ORDER_FIELDS],
      filters: { id: order_id },
    })
    const order = orders[0]
    if (!order) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${order_id} was not found`)
    }
    const displayId = Number(order.display_id)
    if (order.status === "canceled") {
      refuse(`Order #${displayId} is cancelled, and a cancelled order is not shipped`)
    }
    // Cancel order never runs beside this, so one that is still under way is one whose backend died.
    if (await isCancelling(order_id)) {
      refuse(
        `Order #${displayId} is being cancelled, so it isn't shipped. The store finishes that by itself within a few minutes.`
      )
    }
    // The store's checkout gives every order both, so an order without one is a fault to see.
    const { email } = order
    if (!email || !order.shipping_address) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Order #${displayId} has no email or no delivery address`
      )
    }
    const address = orderAddress(order.shipping_address)

    const rows = await container
      .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
      .listShipments({ order_id })
    const facts = (order.fulfillments ?? []).flatMap(
      (fulfilment: Parameters<typeof fulfilmentFacts>[0] | null) =>
        fulfilment ? [fulfilmentFacts(fulfilment)] : []
    )
    if (fulfilledOutside(rows, facts)) {
      refuse(
        `Order #${displayId} was fulfilled in Admin outside Create shipment, so there is nothing to book`
      )
    }
    const current = currentShipment(rows, facts)
    if (current.outcome?.stage === "rto") {
      refuse(
        `Order #${displayId} was returned to origin, and a returned order is not shipped again`
      )
    }
    // Typed by hand, so the code reads the same with or without Medusa's generated types.
    const payments = payingPayments(order) as unknown as RazorpayHeldPayment[]
    if (payments.length === 0) {
      refuse(
        `Order #${displayId} has no payment of its own, online or in cash, and is not shipped until it has one`
      )
    }
    const metadata = (order.metadata ?? {}) as Record<string, unknown>
    const method = paymentMethodOf(order)
    const total = toPaise(Number(order.total))
    const shipped = current.fulfillment_id !== null
    const money = {
      display_id: displayId,
      payment_method: method,
      order_paise: total,
      delivery_paise: toPaise(Number(order.shipping_total)),
      credited_paise: toPaise(creditedOff(order)),
      held_paise: heldPaise(payments),
      waiting_paise: waitingPaise(payments),
    }
    const lines = (order.items ?? []).flatMap((item: PlanItemRow | null) =>
      item ? [{ id: item.id, quantity: Number(item.detail?.quantity ?? 0) }] : []
    )

    const more = piecesIn(order.items, "quantity") - piecesIn(order.items, "fulfilled_quantity")
    if (shipped && more > 0) {
      refuse(
        `Order #${displayId} has its parcel already, ${current.row!.sr_order_ref}, and ${piecesOf(more)} more that ${more === 1 ? "isn't" : "aren't"} in it. The store books one parcel for an order, so nothing was booked. “A parcel that no longer matches its order” in deploy/README.md says what to do.`
      )
    }

    let outgrownInvoice: string | null = null
    let over: ShipmentRow | null = null
    if (!shipped) {
      const open = await openChangeOf(container, order_id)
      if (open === A_REFUND) {
        throw refundsToWrite(
          `A refund of order #${displayId} had stopped halfway, so nothing was booked.`
        )
      }
      if (open) {
        refuse(
          `Order #${displayId} has ${open} that isn't finished, so it isn't shipped. Confirm it or cancel it in Admin first, then create the shipment.`
        )
      }

      // Written on the payment, and not on the order: the two sums below would part by it.
      const unwritten = refundsNotRecorded(order as unknown as RefundOrder)
      if (unwritten.length > 0) {
        const sum = unwritten.reduce((total, { refund }) => total + amountOf(refund), 0)
        throw refundsToWrite(goneBack(displayId, method, paise(sum)))
      }

      const partsWith = parcelRefusal({ ...money, collects_paise: collectedPaise(method, total) })
      if (partsWith) refuse(partsWith)

      // Medusa's fulfilment refuses a piece that isn't reserved, after the invoice and the courier.
      const unreserved = (await readUnreserved(container, [order_id])).get(order_id)
      if (unreserved) {
        const pieces = unreserved.map(({ title }) => title).join(", ")
        refuse(
          `Order #${displayId} is not shipped until every piece is reserved. Not reserved: ${pieces}. Press Allocate items under Summary first`
        )
      }

      const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
      const [invoice] = await readOrderInvoices(invoicing, [order_id])
      const notes = await readOrderCreditNotes(invoicing, [order_id])
      const delivery = deliveryParty(address)
      const standing = invoiceStanding(invoice ?? null, notes, { ...money, lines, delivery }, now())
      if (standing.kind === "refused") throw notesToIssue(standing.why)
      if (standing.kind === "outgrown") outgrownInvoice = standing.invoice_id
      // Written here for its refusals alone, such as a piece with no HSN code: nothing of it is kept.
      if (standing.kind !== "stands" || invoice?.status !== "issued") {
        invoiceSnapshot(await readInvoiceSource(container, order_id))
      }

      const gone = await goneAtRazorpay(payments).catch((error: unknown) => {
        throw error instanceof RazorpayError
          ? new MedusaError(MedusaError.Types.NOT_ALLOWED, unasked(displayId, error))
          : error
      })
      if (gone > 0) {
        throw refundsToWrite(goneBack(displayId, method, gone))
      }

      const { row } = current
      const isOver = row && (outgrownInvoice || isElsewhere(row, address) || (await isGone(row)))
      if (isOver) over = row
    }
    const resumed = over ? null : current.row

    const plan: ShipmentPlan = {
      order_id,
      display_id: displayId,
      placed_at: new Date(order.created_at).toISOString(),
      email,
      total_paise: total,
      payment_method: method,
      money,
      metadata,
      cod_confirmed_at: readOrderMeta(metadata)?.cod_confirmed_at ?? null,
      address,
      items: (order.items ?? []).flatMap((item: PlanItemRow | null) => {
        if (!item) return []
        const left =
          Number(item.detail?.quantity ?? 0) - Number(item.detail?.fulfilled_quantity ?? 0)
        return left > 0 ? [{ id: item.id, quantity: left }] : []
      }),
      current: resumed,
      outgrown_invoice_id: outgrownInvoice,
      over,
      reference: shipmentReference(displayId, rows.length),
      next_reference: shipmentReference(displayId, resumed ? rows.length : rows.length + 1),
      shipped,
      unrecorded_fulfillment_id: current.unrecorded ? current.fulfillment_id : null,
    }
    return new StepResponse(plan)
  }
)

/** A refund that went and that the order doesn't show, in the operator's words. */
const goneBack = (displayId: number, method: PaymentProvider, amount: Paise) =>
  method === "cod"
    ? `A refund of ${formatINR(amount)} of order #${displayId} isn't written on it yet, so nothing was booked.`
    : `Razorpay has given back ${formatINR(amount)} of order #${displayId} that the store didn't know of, so nothing was booked.`

/** Why nobody knows what Razorpay holds of an order, in the operator's words. */
const unasked = (displayId: number, { kind, message }: RazorpayError) =>
  kind === "unavailable"
    ? `Razorpay can't be reached, so nobody knows whether it still holds the money of order #${displayId}, and nothing was booked. Try again in a few minutes.`
    : `Razorpay wouldn't say what it holds of order #${displayId}, so nothing was booked. ${message.replace(/\.$/, "")}. Look its payment up in Razorpay.`

/** Whether an unfinished shipment was booked for an address that the operator has corrected since. */
const isElsewhere = ({ address_key }: ShipmentRow, address: AddressLike) =>
  address_key !== null && address_key !== addressKey(address)

/**
 * Whether Shiprocket has cancelled the order that an unfinished shipment goes on with: a run undid the
 * fulfilment and died before it said so on the row, or somebody cancelled it in Shiprocket's panel. Its
 * label would be stuck on a parcel that nobody comes for.
 */
async function isGone({ sr_order_id, sr_order_ref }: ShipmentRow): Promise<boolean> {
  if (!sr_order_id) return false
  try {
    return await shiprocketClient().isCancelled(sr_order_ref, sr_order_id)
  } catch (error) {
    if (!(error instanceof ShiprocketError)) throw error
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Shiprocket couldn't say whether the courier booked as ${sr_order_ref} still stands: ${error.message}. Press Resume shipment to try again.`
    )
  }
}
