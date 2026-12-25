import { z } from "zod"

// POST /webhooks/courier-events takes Shiprocket's tracking webhook (ADR 0143). The store reads
// the AWB, the status label (`current_status`, or `shipment_status` when the event names no current
// one) and the time Shiprocket wrote, in IST without a zone. The route answers 200 to every event
// Shiprocket sends, so each field reads leniently: text or a number, trimmed, and anything else as
// none, which the route logs instead of the parser refusing it. A field that isn't there is none
// too: zod refuses a missing key unless its schema is optional before the transform.

const text = z
  .unknown()
  .optional()
  .transform((value) =>
    typeof value === "string"
      ? value.trim() || null
      : typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : null
  )

export const CourierEventBody = z
  .object({
    awb: text,
    current_status: text,
    shipment_status: text,
    current_timestamp: text,
  })
  .transform(({ awb, current_status, shipment_status, current_timestamp }) => ({
    awb,
    label: current_status ?? shipment_status,
    timestamp: current_timestamp,
  }))
/** What the route hands the workflow: the AWB, the label and Shiprocket's IST time, each or none. */
export type CourierEventBodyOutput = z.output<typeof CourierEventBody>

/**
 * The order that an event is of, which the store reads only when it knows no shipment by the AWB (ADR
 * 0207): Shiprocket's own id of it, and the store's reference, AK-1042. A parcel that gets another AWB
 * keeps both.
 */
export const CourierEventOrder = z
  .object({ sr_order_id: text, order_id: text })
  .transform(({ sr_order_id, order_id }) => ({ sr_order_id, reference: order_id }))
export type CourierEventOrder = z.output<typeof CourierEventOrder>
