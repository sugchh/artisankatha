import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import type { ShipmentRow } from "../modules/logistics/service"
import { currentShipment, fulfilmentFacts } from "../modules/logistics/shipping"
import { ShiprocketError, shiprocketClient } from "../modules/shiprocket/client"

// A courier that Create shipment booked for a parcel that Medusa holds no fulfilment of, since the
// press stopped halfway. Nothing in Admin cancels such a booking: Medusa's own Cancel is the
// fulfilment's. So whatever takes the ground from under it cancels it at Shiprocket itself: an edit
// that outgrew it (ADR 0171), and Cancel order.

/** The order's shipment that a press left unfinished with Shiprocket's order made, or none. */
export async function unfinishedBooking(
  container: MedusaContainer,
  orderId: string
): Promise<ShipmentRow | null> {
  const rows = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .listShipments({ order_id: orderId })
  if (!rows.some(({ sr_order_id }) => sr_order_id)) return null
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["fulfillments.id", "fulfillments.canceled_at", "fulfillments.data"],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as
    Readonly<{ fulfillments?: (Parameters<typeof fulfilmentFacts>[0] | null)[] | null }> | undefined
  const facts = (order?.fulfillments ?? []).flatMap((one) => (one ? [fulfilmentFacts(one)] : []))
  const { row, fulfillment_id } = currentShipment(rows, facts)
  return row?.sr_order_id && !fulfillment_id ? row : null
}

/**
 * Cancels an unfinished shipment: its order at Shiprocket, with the AWB, and then its row, which no
 * press resumes any more. Refused at Shiprocket, it looks the order up: one that is cancelled already,
 * by a run that stopped before it wrote the row or by the operator in Shiprocket's panel, is found no
 * more. When it can't be cancelled the row keeps why, in the sentence that `saying` makes of
 * Shiprocket's words, and that sentence is the answer. Null once it is cancelled.
 */
export async function withdrawBooking(
  container: MedusaContainer,
  { id, sr_order_id, sr_order_ref }: Pick<ShipmentRow, "id" | "sr_order_id" | "sr_order_ref">,
  saying: (words: string) => string
): Promise<string | null> {
  const logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
  if (sr_order_id) {
    const courier = shiprocketClient()
    try {
      await courier.cancelOrder(sr_order_id).catch(async (error: unknown) => {
        const refused = error instanceof ShiprocketError && error.kind === "refused"
        if (!refused || (await courier.findOrder(sr_order_ref)) !== null) throw error
      })
    } catch (error) {
      if (!(error instanceof ShiprocketError)) throw error
      const failure = saying(error.message.replace(/\.$/, ""))
      await logistics.updateShipments({ id, last_error: failure })
      return failure
    }
  }
  await logistics.updateShipments({ id, stage: "cancelled", last_error: null })
  return null
}
