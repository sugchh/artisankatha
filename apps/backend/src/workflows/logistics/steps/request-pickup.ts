import { createStep } from "@medusajs/framework/workflows-sdk"

import type { ShipmentRow } from "../../../modules/logistics/service"
import { shiprocketShipmentId } from "../../../modules/logistics/shipping"
import { shiprocketClient } from "../../../modules/shiprocket/client"
import { advanceShipment } from "./courier-step"

// The courier's pickup, asked for once (ADR 0141). Shiprocket refuses a second request for a
// shipment already in its pickup queue, so the row's stage records it before the label, and a
// refused request whose pickup Shiprocket has booked (an answer that was lost) is taken as made.
export const requestPickupStep = createStep(
  "request-pickup",
  async (shipment: ShipmentRow, { container }) =>
    advanceShipment(container, shiprocketClient(), shipment, {
      name: "Requesting the pickup",
      done: (row) => row.stage === "pickup_requested" || row.stage === "label_ready",
      call: async (courier, row) => {
        await courier.requestPickup(shiprocketShipmentId(row))
        return { stage: "pickup_requested" }
      },
      recover: (found, row) =>
        found.shipmentId === row.sr_shipment_id && found.pickupBooked
          ? { stage: "pickup_requested" }
          : null,
    })
)
