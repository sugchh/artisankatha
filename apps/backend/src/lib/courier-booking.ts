import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { INVOICING_MODULE } from "../modules/invoicing"
import { printableInvoice, readOrderInvoices } from "../modules/invoicing/document"
import type InvoicingModuleService from "../modules/invoicing/service"
import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import type { ShipmentRow } from "../modules/logistics/service"
import { currentShipment, fulfilmentFacts, isBookedFrom } from "../modules/logistics/shipping"
import { ShiprocketError, shiprocketClient } from "../modules/shiprocket/client"

// A courier that Create shipment booked for a parcel that Medusa holds no fulfilment of, since the
// press stopped halfway. Nothing in Admin cancels such a booking: Medusa's own Cancel is the
// fulfilment's. So whatever takes the ground from under it cancels it at Shiprocket itself: an edit
// that outgrew it (ADR 0171), and Cancel order.

/**
 * The order's shipment that a press left unfinished, or none. Shiprocket can have its order though the
 * row has no id of it, when the answer to the booking was lost.
 */
export async function unfinishedBooking(
  container: MedusaContainer,
  orderId: string
): Promise<ShipmentRow | null> {
  const rows = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .listShipments({ order_id: orderId })
  if (rows.length === 0) return null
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
  return row && !fulfillment_id ? row : null
}

/**
 * The id of the order that a shipment has at Shiprocket. One whose booking was never answered is looked
 * up under its reference, and is this shipment's only when it says what the order's invoice says:
 * another shopper's order can stand there. While Shiprocket can't be asked it has none, as before the
 * look: such an order has no courier, and nothing waits for it.
 */
async function bookedAs(
  container: MedusaContainer,
  { order_id, sr_order_id, sr_order_ref }: ShipmentRow
): Promise<string | null> {
  if (sr_order_id) return sr_order_id
  const [found, [invoice], { data }] = await Promise.all([
    shiprocketClient()
      .findOrder(sr_order_ref)
      .catch((error: unknown) => {
        if (error instanceof ShiprocketError) return null
        throw error
      }),
    readOrderInvoices(container.resolve<InvoicingModuleService>(INVOICING_MODULE), [order_id]),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["created_at"],
      filters: { id: order_id },
    }),
  ])
  if (!found || !invoice) return null
  const placedAt = (data[0] as unknown as Readonly<{ created_at: string | Date }>).created_at
  return isBookedFrom(found, printableInvoice(invoice), placedAt) ? found.orderId : null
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
  row: ShipmentRow,
  saying: (words: string) => string
): Promise<string | null> {
  const logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
  const { id, sr_order_ref } = row
  const sr_order_id = await bookedAs(container, row)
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
