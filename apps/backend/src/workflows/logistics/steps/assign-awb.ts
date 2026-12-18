import { createStep } from "@medusajs/framework/workflows-sdk"

import type { ShipmentRow } from "../../../modules/logistics/service"
import { shiprocketShipmentId } from "../../../modules/logistics/shipping"
import { shiprocketClient, trackingPageOf } from "../../../modules/shiprocket/client"
import { advanceShipment } from "./courier-step"

// The AWB, with the courier Shiprocket recommends, and Shiprocket's tracking page for it (ADR
// 0141), kept before anything else can fail, so a resume never assigns a second AWB. Refused
// because the shipment already has one (an answer that was lost), the step takes it.
export const assignAwbStep = createStep(
  "assign-awb",
  async (shipment: ShipmentRow, { container }) =>
    advanceShipment(container, shiprocketClient(), shipment, {
      name: "Assigning the AWB",
      done: (row) => row.awb !== null,
      call: async (courier, row) => {
        const { awb } = await courier.assignAwb(shiprocketShipmentId(row))
        return { awb, tracking_url: trackingPageOf(awb), stage: "awb_assigned" }
      },
      recover: (found, row) =>
        found.shipmentId === row.sr_shipment_id && found.awb
          ? { awb: found.awb, tracking_url: trackingPageOf(found.awb), stage: "awb_assigned" }
          : null,
    })
)
