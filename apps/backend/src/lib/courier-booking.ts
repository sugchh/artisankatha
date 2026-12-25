import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { cancelFulfillmentWorkflow } from "@medusajs/medusa/core-flows"

import { INVOICING_MODULE } from "../modules/invoicing"
import { printableInvoice, readOrderInvoices } from "../modules/invoicing/document"
import type InvoicingModuleService from "../modules/invoicing/service"
import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import type { ShipmentRow } from "../modules/logistics/service"
import { currentShipment, fulfilmentFacts, isBookedFrom } from "../modules/logistics/shipping"
import { ShiprocketError, shiprocketClient } from "../modules/shiprocket/client"
import { causeOf } from "./errors"
import { closeEmptyReceive } from "./open-changes"
import {
  PIECES_FIELDS,
  isHalfSent,
  settlePieces,
  withoutPieces,
  type PiecesOrder,
} from "./parcel-pieces"
import { reportFailure } from "./report"

// A courier that Create shipment booked for a parcel that Medusa holds no fulfilment of, since the
// press stopped halfway. Nothing in Admin cancels such a booking: Medusa's own Cancel is the
// fulfilment's. So whatever takes the ground from under it cancels it at Shiprocket itself: an edit
// that outgrew it (ADR 0192), and Cancel order.

/** The order's parcel as `currentShipment` finds it, and whether its order's lines say less than it has. */
async function currentOf(container: MedusaContainer, orderId: string) {
  const rows = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .listShipments({ order_id: orderId })
  if (rows.length === 0) return null
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [...PIECES_FIELDS, "fulfillments.data"],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = (data[0] ?? {}) as unknown as PiecesOrder
  const facts = (order.fulfillments ?? []).flatMap((one) => (one ? [fulfilmentFacts(one)] : []))
  return { ...currentShipment(rows, facts), half: isHalfSent(order) }
}

/**
 * The order's shipment that a press left unfinished, or none. Shiprocket can have its order though the
 * row has no id of it, when the answer to the booking was lost.
 */
export async function unfinishedBooking(
  container: MedusaContainer,
  orderId: string
): Promise<ShipmentRow | null> {
  const current = await currentOf(container, orderId)
  return current && !current.fulfillment_id ? current.row : null
}

/**
 * Goes on with a parcel that a run left halfway, and leaves any other as it is: its order's lines and
 * the shelf then say what the parcel has. A cancel that died can have reached Shiprocket, and nobody
 * comes for that parcel any more: its fulfilment is cancelled too, and the next one is booked anew.
 */
export async function resumeParcel(container: MedusaContainer, orderId: string): Promise<void> {
  const current = await currentOf(container, orderId)
  if (current?.row && current.fulfillment_id && current.half && (await isGone(current.row))) {
    const id = current.fulfillment_id
    await cancelFulfillmentWorkflow(container).run({ input: { id } })
  }
  await settlePieces(container, orderId)
}

/**
 * Cancels a parcel by Medusa's own route, its pieces first: back on the shelf, and unsent on the order.
 * Whatever a cancel that stopped halfway did already isn't done again. When the route fails, the parcel
 * is as Shiprocket says: it stands, with its pieces, or its courier is cancelled and so is the rest.
 */
export async function cancelParcel(
  container: MedusaContainer,
  orderId: string,
  fulfillmentId: string,
  route: (container: MedusaContainer) => Promise<void>
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["fulfillments.id", "fulfillments.shipped_at"],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as
    Readonly<{ fulfillments?: ({ id: string; shipped_at?: unknown } | null)[] | null }> | undefined
  const parcel = order?.fulfillments?.find((one) => one?.id === fulfillmentId)
  await closeEmptyReceive(container, orderId)
  // Medusa's route refuses one that has left, or that is no parcel of this order.
  if (parcel && !parcel.shipped_at) await settlePieces(container, orderId, fulfillmentId)
  try {
    await route(withoutPieces(container))
  } catch (error) {
    await resumeParcel(container, orderId).catch((cause: unknown) => {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger.warn(`a parcel is half cancelled order_id=${orderId}: ${causeOf(cause)}`)
    })
    throw error
  }
}

/**
 * The container that Medusa's own workflow marks a parcel as shipped or delivered in, once the order
 * says what the parcel has. A parcel that came back to the warehouse is left as Medusa has it.
 */
export async function goOnWithParcel(
  container: MedusaContainer,
  orderId: string
): Promise<MedusaContainer> {
  await closeEmptyReceive(container, orderId)
  const current = await currentOf(container, orderId)
  if (current?.outcome?.stage === "rto") return container
  await settlePieces(container, orderId)
  return withoutPieces(container)
}

/**
 * Whether Shiprocket has cancelled the order that an unfinished shipment goes on with: a run undid the
 * fulfilment and died before it said so on the row, or somebody cancelled it in Shiprocket's panel. Its
 * label would be stuck on a parcel that nobody comes for.
 */
export async function isGone({ sr_order_id, sr_order_ref }: ShipmentRow): Promise<boolean> {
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

/**
 * The id of the order that a shipment has at Shiprocket. One whose booking was never answered is looked
 * up under its reference, and is this shipment's only when it names the order, or says what the order's
 * invoice says: another shopper's order can stand there. When that can't be told, or Shiprocket can't be
 * asked, the operator is asked to look, and nothing waits for it: such an order has no courier.
 */
async function bookedAs(
  container: MedusaContainer,
  { order_id, sr_order_id, sr_order_ref, last_error }: ShipmentRow
): Promise<string | null> {
  if (sr_order_id) return sr_order_id
  const [found, [invoice], { data }] = await Promise.all([
    shiprocketClient()
      .findOrder(sr_order_ref)
      .catch((error: unknown) => {
        if (error instanceof ShiprocketError) return "unasked" as const
        throw error
      }),
    readOrderInvoices(container.resolve<InvoicingModuleService>(INVOICING_MODULE), [order_id]),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["created_at"],
      filters: { id: order_id },
    }),
  ])
  // A shipment that no booking failed for, such as one that waits for its e-way bill, was never sent.
  if (!found || !invoice || (found === "unasked" && !last_error)) return null
  if (found !== "unasked") {
    const { created_at } = data[0] as unknown as Readonly<{ created_at: string | Date }>
    const order = { id: order_id, placed_at: created_at }
    if (isBookedFrom(found, printableInvoice(invoice), order)) return found.orderId
    // One that names another order is that one's, and no question.
    if (found.madeFor) return null
  }
  const why =
    found === "unasked"
      ? `Shiprocket couldn't be asked whether it has an order ${sr_order_ref}, which the store booked and never had an answer for`
      : `Shiprocket has an order ${sr_order_ref} that may be this one's: the store booked it, never had an answer, and can't tell from what Shiprocket says`
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const look = `${why}. It has no courier yet. Look at it there, and cancel it if it is this order's`
  reportFailure(logger, "courier_order_unknown", { order_id }, look)
  return null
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
