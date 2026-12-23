import { formatINR, toPaise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../modules/invoicing"
import { readOrderInvoices } from "../modules/invoicing/document"
import type InvoicingModuleService from "../modules/invoicing/service"
import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import {
  addressKey,
  consignmentPaise,
  currentParcel,
  type FulfilmentRow,
} from "../modules/logistics/shipping"
import {
  PAYMENT_METHOD_FIELDS,
  addressFields,
  orderAddress,
  paymentMethodOf,
  type MethodPayment,
  type PaidOrder,
} from "./order-view"
import { collectedPaise } from "./parcel-money"
import { redisClient } from "./redis"
import { reportFailure } from "./report"

// An order that the operator changed in Admin once its parcel was booked (ADR 0171). Medusa lets the
// address change and pieces be added at any time, and the courier hears of neither: the parcel went to
// the old address, or a second piece was paid for that nothing could send. The store can't tell which of
// the two the operator wants to change, so it tells what the courier has, once for each change.

const TOLD_FOR_S = 30 * 24 * 3600

type OrderRow = PaidOrder<MethodPayment> &
  Readonly<{
    display_id: unknown
    status: string
    total: unknown
    shipping_address?: Parameters<typeof orderAddress>[0] | null
    items?:
      | readonly (Readonly<{
          detail?: Readonly<{ quantity?: unknown; fulfilled_quantity?: unknown }> | null
        }> | null)[]
      | null
    fulfillments?: readonly (FulfilmentRow | null)[] | null
  }>

/** A number of pieces, in words. */
export const piecesOf = (count: number) => (count === 1 ? "1 piece" : `${count} pieces`)

/** Tells the operator when an order's parcel, booked and not yet delivered, no longer matches it. */
export async function tellOfOutgrownParcel(
  container: MedusaContainer,
  orderId: string
): Promise<void> {
  const [{ data }, rows] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "status",
        "total",
        "items.detail.quantity",
        "items.detail.fulfilled_quantity",
        "fulfillments.id",
        "fulfillments.canceled_at",
        "fulfillments.delivered_at",
        "fulfillments.data",
        ...addressFields("shipping_address"),
        ...PAYMENT_METHOD_FIELDS,
      ],
      filters: { id: orderId },
    }),
    container
      .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
      .listShipments({ order_id: orderId }),
  ])
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as OrderRow | undefined
  if (!order || order.status === "canceled") return
  const { shipment, fulfilment } = currentParcel(
    rows,
    (order.fulfillments ?? []).flatMap((one) => (one ? [one] : []))
  )
  if (!shipment || !fulfilment || fulfilment.delivered_at) return

  const count = (key: "quantity" | "fulfilled_quantity") =>
    (order.items ?? []).reduce((sum, item) => sum + Number(item?.detail?.[key] ?? 0), 0)
  const [sent, more] = [
    count("fulfilled_quantity"),
    count("quantity") - count("fulfilled_quantity"),
  ]
  const address = order.shipping_address && addressKey(orderAddress(order.shipping_address))
  const moved = shipment.address_key !== null && address !== shipment.address_key
  if (!moved && more <= 0) return

  const told = `parcel-outgrown:${shipment.id}:${address}:${more}`
  if ((await redisClient().set(told, "1", "EX", TOLD_FOR_S, "NX")) === null) return
  const [invoice] = await readOrderInvoices(
    container.resolve<InvoicingModuleService>(INVOICING_MODULE),
    [orderId]
  )
  const collects = collectedPaise(
    paymentMethodOf(order),
    consignmentPaise(invoice ?? null, toPaise(Number(order.total)))
  )
  const has = `The courier has ${piecesOf(sent)} as ${shipment.sr_order_ref}, and collects ${collects > 0 ? formatINR(collects) : "nothing"}`
  const why = [
    `Order #${Number(order.display_id)} was changed after its parcel was booked`,
    has,
    ...(moved ? ["The parcel goes to the address from before the change"] : []),
    ...(more > 0
      ? [
          `${piecesOf(more)} more on the order ${more === 1 ? "isn't" : "aren't"} in it, and no other parcel takes ${more === 1 ? "it" : "them"}`,
        ]
      : []),
  ].join(". ")
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  reportFailure(logger, "parcel_outgrown", { order_id: orderId, awb: shipment.awb }, why)
}
