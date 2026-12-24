import { CASH_ON_DELIVERY, formatINR, type Paise } from "@artisankatha/shared"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import { awaitsItsCash, type CashOrder, type CashParcels, type CashPayment } from "./cash-owed"
import { underCaptureLock } from "./cod-capture"
import { isUnderWay } from "./locks"
import { paiseOf } from "./money"
import { PAID_FOR_ORDER_FIELDS } from "./order-view"

// The rules of the store on Admin's own buttons that record a payment on an order (ADR 0171): Capture
// payment, Mark as paid and Check status, which are Medusa's routes.
//
// One run at a time records a payment on an order. Medusa looks for the order's transaction and then
// writes it, with nothing between two that look at once, so a press in the second of a delivery
// recorded the cash twice, and Admin then offered it to the shopper as a refund. So each button holds
// the lock that the store's own captures hold.
//
// And the cash of a parcel is recorded once the parcel is delivered, not before (the owner's "Block
// until delivered", 23 December 2026). An order that already reads as paid would be collected again at
// the door, or offered to the shopper as a refund when the parcel came back. Mark as paid leads to the
// same place on a cash order that was edited before its parcel. After the delivery both work as they
// did, for cash that the store couldn't record by itself, or the rest of an order after a return.
//
// Nor does Mark as paid write down more than the order owes: Medusa takes whatever amount the payment
// was opened with, and leaves that as it was when an edit makes the order cheaper than what was paid.

/** What the button's route names, and the amount that a capture asks for, if it names one. */
type RouteRecord = Readonly<{
  entity: "payment" | "payment_collection" | "order"
  id: string
  asked?: number
}>

/** Runs one of Admin's routes that record a payment on its order, or refuses the press in words. */
export async function recordPayment(
  container: MedusaContainer,
  record: RouteRecord,
  route: () => Promise<void>
): Promise<void> {
  const { orderId, cash, amount } = await whatItRecords(container, record)
  if (record.entity === "payment") refuseAPart(record.asked, amount)
  // A payment of no order yet records nothing on one, and a record that is gone is Medusa's to refuse.
  if (!orderId) return route()
  try {
    await underCaptureLock(container, orderId, undefined, async () => {
      if (cash) await refuseBeforeDelivery(container, orderId)
      if (record.entity === "payment_collection" && amount) {
        await refuseMoreThanOwed(container, orderId, paiseOf(amount))
      }
      await route()
    })
  } catch (error) {
    if (!isUnderWay(error)) throw error
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The store is recording a payment of this order right now. Reload the page in a minute, and press again only if it still shows an outstanding amount."
    )
  }
}

type Linked = Readonly<{ order?: Readonly<{ id: string }> | null }>
type RecordRow = Linked &
  Readonly<{
    provider_id?: string | null
    amount?: BigNumberInput
    payment_collection?: Linked | null
  }>

/**
 * The order whose payment the route records, if it has one, whether that can be its cash, and what the
 * payment is for.
 */
async function whatItRecords(
  container: MedusaContainer,
  { entity, id }: RouteRecord
): Promise<Readonly<{ orderId?: string; cash: boolean; amount?: BigNumberInput }>> {
  // Check status asks a payment's provider, and cash has none to ask.
  if (entity === "order") return { orderId: id, cash: false }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const fields =
    entity === "payment"
      ? ["amount", "provider_id", "payment_collection.order.id"]
      : ["amount", "order.id"]
  const { data } = await query.graph({ entity, fields, filters: { id } })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const row = data[0] as unknown as RecordRow | undefined
  return entity === "payment"
    ? {
        orderId: row?.payment_collection?.order?.id,
        cash: row?.provider_id === CASH_ON_DELIVERY,
        amount: row?.amount,
      }
    : { orderId: row?.order?.id, cash: true, amount: row?.amount }
}

/** Refuses to record the cash of an order that the courier has yet to collect. */
async function refuseBeforeDelivery(container: MedusaContainer, orderId: string): Promise<void> {
  const [{ data }, shipments] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: [
        "display_id",
        "status",
        ...PAID_FOR_ORDER_FIELDS,
        "payment_collections.payments.id",
        "payment_collections.payments.provider_id",
        "fulfillments.id",
        "fulfillments.canceled_at",
        "fulfillments.delivered_at",
        "fulfillments.data",
      ],
      filters: { id: orderId },
    }),
    container
      .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
      .listShipments({ order_id: orderId }),
  ])
  const order = data[0] as unknown as
    (CashOrder<CashPayment> & CashParcels & Readonly<{ display_id: unknown }>) | undefined
  // A cancelled order is Medusa's to refuse.
  if (!order || order.status === "canceled" || !awaitsItsCash(order, shipments)) return
  const number = `Order #${Number(order.display_id)}`
  const words = shipments.some(({ stage }) => stage === "rto")
    ? `${number}'s parcel came back to the warehouse, so the courier collected no cash for it. Press Receive the parcel under Order operations, if its pieces aren't in yet.`
    : `${number} is cash on delivery: the courier collects the cash, and the store records it by itself once the parcel is delivered. If the shopper wants to pay before that, cancel the order and have them order again online.`
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, words)
}

/**
 * Refuses a capture of less than the payment. Razorpay takes the whole of it all the same, the order
 * records the part, and Medusa refuses every capture after it. Admin always sends the whole amount.
 */
function refuseAPart(asked: number | undefined, amount: BigNumberInput | undefined): void {
  if (asked === undefined || amount === undefined || paiseOf(asked) >= paiseOf(amount)) return
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    `Nothing was saved. This payment is for ${formatINR(paiseOf(amount))}, and is captured whole: Medusa never takes the rest of one that was captured in part. Press Capture payment on the order's page.`
  )
}

/** What an order owes now, as Admin shows it, and the words for it. */
async function owedBy(container: MedusaContainer, orderId: string) {
  // With its total, which is how Admin reads an order's sums, and Medusa for the rest of an edit.
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["display_id", "total", "summary.*"],
    filters: { id: orderId },
  })
  const order = data[0] as unknown as
    | Readonly<{ display_id: unknown; summary?: { pending_difference?: BigNumberInput } | null }>
    | undefined
  if (!order) return null
  const owed = Math.max(0, paiseOf(order.summary?.pending_difference ?? 0)) as Paise
  const owes = `order #${Number(order.display_id)} owes ${owed > 0 ? formatINR(owed) : "nothing"}`
  return { owed, owes }
}

/** Refuses to mark a payment as paid that is for more than its order owes. */
async function refuseMoreThanOwed(
  container: MedusaContainer,
  orderId: string,
  amount: Paise
): Promise<void> {
  const order = await owedBy(container, orderId)
  if (!order || amount <= order.owed) return
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    `Nothing was saved. This payment is for ${formatINR(amount)}, and ${order.owes} now. Reload the page: Admin then shows what is still to be paid.`
  )
}

/**
 * Refuses to open a payment of an order for another amount than it owes, on Medusa's own route for it.
 * No page of Admin and none of the store's code uses that route: an edit opens its own rest from inside.
 */
export async function refuseOtherThanOwed(
  req: MedusaRequest<Readonly<{ order_id: string; amount: number }>>,
  _res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> {
  const { order_id, amount } = req.validatedBody
  const order = await owedBy(req.scope, order_id)
  // Medusa says that an order isn't there.
  if (!order || (order.owed > 0 && paiseOf(amount) === order.owed)) return next()
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    `Nothing was saved. A payment is opened for exactly what the order still owes, and ${order.owes}.`
  )
}
