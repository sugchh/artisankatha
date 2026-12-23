import {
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
import { readUnreserved } from "../../../lib/unreserved"
import { INVOICING_MODULE } from "../../../modules/invoicing"
import { readOrderCreditNotes, readOrderInvoices } from "../../../modules/invoicing/document"
import type InvoicingModuleService from "../../../modules/invoicing/service"
import { creditedOff } from "../../../modules/invoicing/source"
import { invoiceStanding } from "../../../modules/invoicing/standing"
import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import type { ShipmentRow } from "../../../modules/logistics/service"
import {
  courierBookingRefusal,
  currentShipment,
  fulfilledOutside,
  fulfilmentFacts,
  shipmentReference,
} from "../../../modules/logistics/shipping"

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
  /** The unfinished shipment that was booked from that invoice, to cancel for a new one. */
  outgrown: ShipmentRow | null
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
  "fulfillments.id",
  "fulfillments.canceled_at",
  "fulfillments.data",
] as const

// The first step of every press of Create shipment (ADR 0141): the order as the shipment needs it,
// and which of its shipment rows the press works on (`currentShipment`). Before anything is
// written, it refuses a press outside production that would book the real Shiprocket; a cancelled
// order, which the invoice step would refuse only after the phone confirmation had been kept, and one
// whose cancellation a dead backend left for the job to finish; an
// order the courier returned to origin (ADR 0143), which the widget offers nothing for but a
// request straight to the route could ship again; one that no payment paid for, such as a half-made
// order, since nothing says what the courier has to collect (ADR 0168); one of which the courier's
// cash and the store's money don't add up to what it comes to (ADR 0171); and one with a piece that
// isn't reserved, which the shop may have sold to somebody else (ADR 0172).
//
// An order edited in Admin since its first press, or since its parcel was cancelled, has outgrown its
// invoice, and the Shiprocket order made from it. Both are cancelled for new ones, so the courier
// collects what the shopper is told.
/** An order's line as the plan reads it, typed by hand for a check without generated types. */
type PlanItemRow = Readonly<{
  id: string
  detail?: { quantity?: unknown; fulfilled_quantity?: unknown } | null
}>

export const readShipmentPlanStep = createStep(
  "read-shipment-plan",
  async ({ order_id }: ReadShipmentPlanInput, { container }) => {
    const refusal = courierBookingRefusal(
      config.appEnv,
      config.phase === "run" ? config.shiprocket?.apiBaseUrl : undefined
    )
    if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)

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
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order #${displayId} is cancelled, and a cancelled order is not shipped`
      )
    }
    // Cancel order never runs beside this, so one that is still under way is one whose backend died.
    if (await isCancelling(order_id)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order #${displayId} is being cancelled, so it isn't shipped. The store finishes that by itself within a few minutes.`
      )
    }
    // The store's checkout gives every order both, so an order without one is a fault to see.
    const { email, shipping_address: address } = order
    if (!email || !address) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Order #${displayId} has no email or no delivery address`
      )
    }

    const rows = await container
      .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
      .listShipments({ order_id })
    const facts = (order.fulfillments ?? []).flatMap(
      (fulfilment: Parameters<typeof fulfilmentFacts>[0] | null) =>
        fulfilment ? [fulfilmentFacts(fulfilment)] : []
    )
    if (fulfilledOutside(rows, facts)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order #${displayId} was fulfilled in Admin outside Create shipment, so there is nothing to book`
      )
    }
    const current = currentShipment(rows, facts)
    if (current.outcome?.stage === "rto") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order #${displayId} was returned to origin, and a returned order is not shipped again`
      )
    }
    if (payingPayments(order).length === 0) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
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
      held_paise: heldPaise(payingPayments(order)),
      waiting_paise: waitingPaise(payingPayments(order)),
    }
    const lines = (order.items ?? []).flatMap((item: PlanItemRow | null) =>
      item ? [{ id: item.id, quantity: Number(item.detail?.quantity ?? 0) }] : []
    )

    // Nothing is left to refuse or to replace once the parcel is Medusa's.
    let outgrownInvoice: string | null = null
    if (!shipped) {
      const refusal = parcelRefusal({ ...money, collects_paise: collectedPaise(method, total) })
      if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)

      // Medusa's fulfilment refuses a piece that isn't reserved, after the invoice and the courier.
      const unreserved = (await readUnreserved(container, [order_id])).get(order_id)
      if (unreserved) {
        const pieces = unreserved.map(({ title }) => title).join(", ")
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Order #${displayId} is not shipped until every piece is reserved. Not reserved: ${pieces}. Press Allocate items under Summary first`
        )
      }

      const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
      const [invoice] = await readOrderInvoices(invoicing, [order_id])
      const notes = await readOrderCreditNotes(invoicing, [order_id])
      const standing = invoiceStanding(invoice ?? null, notes, { ...money, lines }, now())
      if (standing.kind === "refused") {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, standing.why)
      }
      if (standing.kind === "outgrown") outgrownInvoice = standing.invoice_id
    }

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
      address: orderAddress(address),
      items: (order.items ?? []).flatMap((item: PlanItemRow | null) => {
        if (!item) return []
        const left =
          Number(item.detail?.quantity ?? 0) - Number(item.detail?.fulfilled_quantity ?? 0)
        return left > 0 ? [{ id: item.id, quantity: left }] : []
      }),
      current: outgrownInvoice ? null : current.row,
      outgrown_invoice_id: outgrownInvoice,
      outgrown: outgrownInvoice ? current.row : null,
      reference: shipmentReference(displayId, rows.length),
      next_reference: shipmentReference(
        displayId,
        current.row && !outgrownInvoice ? rows.length : rows.length + 1
      ),
      shipped,
      unrecorded_fulfillment_id: current.unrecorded ? current.fulfillment_id : null,
    }
    return new StepResponse(plan)
  }
)
