import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import type { ShipmentRow } from "../modules/logistics/service"
import {
  PARCEL_FULFILMENT_FIELDS,
  fulfilmentFacts,
  fulfilmentsOf,
  type FulfilmentRow,
} from "../modules/logistics/shipping"
import type { CourierEvent } from "../modules/logistics/tracking"
import { ShiprocketError, shiprocketClient, trackingPageOf } from "../modules/shiprocket/client"
import { assertHeld } from "./lease"
import { reportFailure } from "./report"
import { notToldYet } from "./report-once"

// A parcel that another courier takes over (ADR 0207). Shiprocket gives it a new AWB on the same order,
// and says so in the scans of the new one alone. Such a scan names an AWB that no shipment has, and is
// matched by Shiprocket's id of the order. The webhook carries no signature (ADR 0143), so Shiprocket's
// own list says which AWB the parcel has, and only that one is taken over. The AWBs of before stay on the
// shipment: their scans can still come, name the same order, and change nothing. A scan of a parcel of the
// store's that no shipment takes is told to the operator.

/** What a scan's AWB is to a shipment. */
export type ScannedAwb =
  /** The parcel's own, now if it wasn't before. */
  | Readonly<{ is: "own"; awb: string }>
  /** One that the parcel had before. */
  | Readonly<{ is: "earlier" }>
  /** Neither: Shiprocket says that the parcel has this one, or none. */
  | Readonly<{ is: "another"; has: string | null }>

/** Whether the parcel had this AWB before another courier took it. */
const isEarlierAwb = ({ earlier_awbs }: Pick<ShipmentRow, "earlier_awbs">, awb: string) =>
  earlier_awbs?.includes(awb) ?? false

/** Why no shipment takes a scan: its parcel no longer has the AWB, or nothing under way is known by it. */
export type NoShipment = "earlier_awb" | "unknown_awb"

/**
 * The shipment under way whose order a scan names, though its AWB is no shipment's. One that is back in the
 * warehouse or cancelled is over, and takes no new AWB.
 */
export async function shipmentByOrder(
  container: MedusaContainer,
  awb: string,
  order: CourierEvent["order"]
): Promise<ShipmentRow | NoShipment> {
  if (!order?.sr_order_id) return "unknown_awb"
  const [row] = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .listShipments({ sr_order_id: order.sr_order_id })
  if (!row) return "unknown_awb"
  if (isEarlierAwb(row, awb)) return "earlier_awb"
  return row.stage === "rto" || row.stage === "cancelled" ? "unknown_awb" : row
}

/**
 * Takes the AWB of a scan over when Shiprocket says that the shipment's parcel has it now, and answers what
 * it is to the shipment. `scanned` is left out for a scan that named the shipment's own as it came. It runs
 * under the parcel's lock.
 */
export async function takeAwb(
  container: MedusaContainer,
  shipmentId: string,
  scanned?: string
): Promise<ScannedAwb> {
  const row = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .retrieveShipment(shipmentId)
  if (scanned === undefined || scanned === row.awb) return { is: "own", awb: row.awb! }
  if (isEarlierAwb(row, scanned)) return { is: "earlier" }
  const orders = await shiprocketClient().ordersUnder(row.sr_order_ref)
  const live = orders.find(({ orderId, cancelled }) => orderId === row.sr_order_id && !cancelled)
  if (live?.awb !== scanned) return { is: "another", has: live?.awb ?? null }
  await takeOver(container, row, scanned)
  return { is: "own", awb: scanned }
}

/** A fulfilment as Query reads it with the ids of its labels, which Medusa changes them by. */
type LabelledFulfilment = Omit<FulfilmentRow, "labels"> &
  Readonly<{
    labels?: readonly (Readonly<{ id: string; tracking_number?: string }> | null)[] | null
  }>

/**
 * Puts the new AWB and its page wherever the old one was: on the fulfilment, which the shopper's page and
 * the email read, and then on the shipment. In this order, a run that dies between the two leaves the scan
 * as one of a new AWB, and the next try does both again. The link to the label goes, since the label names
 * the old AWB.
 */
async function takeOver(container: MedusaContainer, row: ShipmentRow, awb: string): Promise<void> {
  const tracking_url = trackingPageOf(awb)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [...PARCEL_FULFILMENT_FIELDS, "fulfillments.labels.id"],
    filters: { id: row.order_id },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as
    Readonly<{ fulfillments?: readonly (LabelledFulfilment | null)[] | null }> | undefined
  const fulfilments = (order?.fulfillments ?? []).flatMap((one) =>
    one ? [{ ...one, ...fulfilmentFacts(one) }] : []
  )
  for (const { id, data: booked, labels } of fulfilmentsOf(row, fulfilments)) {
    assertHeld()
    await container.resolve(Modules.FULFILLMENT).updateFulfillment(id, {
      data: { ...(booked as Record<string, unknown>), awb },
      // A label that the operator typed in Mark as shipped stays as it is.
      labels: (labels ?? []).flatMap((label) => {
        if (!label) return []
        return label.tracking_number === row.awb
          ? { id: label.id, tracking_number: awb, tracking_url, label_url: "" }
          : { id: label.id }
      }),
    })
  }
  assertHeld()
  await container.resolve<LogisticsModuleService>(LOGISTICS_MODULE).updateShipments({
    ...{ id: row.id, awb, tracking_url, label_url: null },
    earlier_awbs: [...(row.earlier_awbs ?? []), ...(row.awb ? [row.awb] : [])],
  })
}

/** Longer than a parcel is on its way, there and back: its AWB has no scan after that. */
const LONGEST_WAY_DAYS = 90

/**
 * The report of a scan that no shipment takes though its parcel is the store's, once for each AWB. `why`
 * is what Shiprocket says of the parcel.
 */
async function tellUnmatched(
  container: MedusaContainer,
  { awb, label }: Pick<CourierEvent, "awb" | "label">,
  { orderId, reference }: Readonly<{ orderId: string; reference: string }>,
  why: string
): Promise<void> {
  if (!(await notToldYet(`scan_unmatched:${awb}`, LONGEST_WAY_DAYS))) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const ids = { order_id: orderId, awb, courier_status: label }
  const scan = `Shiprocket told of ${label} for AWB ${awb}, as the parcel of ${reference}`
  reportFailure(logger, "scan_unmatched", ids, `${scan}. ${why}`)
}

/** Tells of a scan that named a shipment's order, and an AWB that isn't its parcel's. */
export function tellOfAnotherAwb(
  container: MedusaContainer,
  { order_id, sr_order_ref }: Pick<ShipmentRow, "order_id" | "sr_order_ref">,
  scan: Pick<CourierEvent, "awb" | "label">,
  has: string | null
): Promise<void> {
  const its = has ? `this parcel has AWB ${has}` : "this order has no parcel under way"
  const why = `It says that ${its}, so nothing was changed`
  return tellUnmatched(container, scan, { orderId: order_id, reference: sr_order_ref }, why)
}

/**
 * Tells of a scan of a parcel that no shipment has, when the store booked it. Shiprocket keeps the store's
 * own id of the order in the comment that the booking had (ADR 0192). Any other parcel of the account, such
 * as one of the old store's, is only in the log. While Shiprocket can't be asked nobody knows whose it is,
 * and the parcel's next scan asks again.
 */
export async function tellOfOwnParcel(
  container: MedusaContainer,
  { order, ...scan }: CourierEvent
): Promise<void> {
  const { sr_order_id, reference } = order ?? {}
  if (!sr_order_id || !reference) return
  const orders = await shiprocketClient()
    .ordersUnder(reference)
    .catch((error: unknown) => {
      if (error instanceof ShiprocketError) return []
      throw error
    })
  const orderId = orders.find((one) => one.orderId === sr_order_id)?.madeFor
  if (!orderId) return
  const why = "The store booked that parcel, and has no shipment under way for it"
  await tellUnmatched(container, scan, { orderId, reference }, why)
}
