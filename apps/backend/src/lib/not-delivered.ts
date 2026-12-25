import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import { fulfilmentFacts, fulfilmentsOf } from "../modules/logistics/shipping"
import {
  PAYMENT_METHOD_FIELDS,
  paymentMethodOf,
  type MethodPayment,
  type PaidOrder,
} from "./order-view"

// Admin's Mark as delivered on a parcel that wasn't (ADR 0192). It has the store record a cash order's
// cash, which nobody paid, and Admin then offers it to the shopper as a refund. The button stays for a
// parcel that did arrive and whose scan was lost.

const WORDS = {
  cameBack:
    "Nothing was saved. The courier brought this parcel back to the warehouse, so it wasn't delivered. Press Receive the parcel under Order operations, if its pieces aren't in yet.",
  notLeft:
    "Nothing was saved. This parcel hasn't left yet, as far as the store knows. If the courier has delivered it, press Mark as shipped first, and then Mark as delivered.",
} as const

type Parcel = Readonly<{
  id: string
  canceled_at?: string | Date | null
  shipped_at?: string | Date | null
  delivered_at?: string | Date | null
  data?: unknown
}>
type OrderRow = PaidOrder<MethodPayment> &
  Readonly<{ fulfillments?: readonly (Parcel | null)[] | null }>

/** Refuses to mark a parcel as delivered that came back, or a cash order's that hasn't left. */
export async function refuseUndelivered(
  container: MedusaContainer,
  orderId: string,
  fulfilmentId: string
): Promise<void> {
  const [{ data }, shipments] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: [
        ...PAYMENT_METHOD_FIELDS,
        "fulfillments.id",
        "fulfillments.canceled_at",
        "fulfillments.shipped_at",
        "fulfillments.delivered_at",
        "fulfillments.data",
      ],
      filters: { id: orderId },
    }),
    container
      .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
      .listShipments({ order_id: orderId }),
  ])
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as OrderRow | undefined
  const parcel = (order?.fulfillments ?? []).find((one) => one?.id === fulfilmentId)
  // What is gone, cancelled or delivered already is Medusa's to refuse.
  if (!order || !parcel || parcel.canceled_at || parcel.delivered_at) return
  const cameBack = shipments
    .filter(({ stage }) => stage === "rto")
    .some((row) => fulfilmentsOf(row, [fulfilmentFacts(parcel)]).length > 0)
  const words = cameBack
    ? WORDS.cameBack
    : !parcel.shipped_at && paymentMethodOf(order) === "cod"
      ? WORDS.notLeft
      : null
  if (words) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, words)
}
