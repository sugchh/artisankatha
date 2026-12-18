import { createStep } from "@medusajs/framework/workflows-sdk"

import type { ShipmentRow } from "../../../modules/logistics/service"
import { shiprocketShipmentId } from "../../../modules/logistics/shipping"
import { shiprocketClient } from "../../../modules/shiprocket/client"
import { advanceShipment } from "./courier-step"

// The parcel's label (ADR 0141), which the operator opens from its link and sticks on the parcel:
// the last courier step before the fulfilment. A label can be made again, so a refusal is
// Shiprocket's last word.
export const generateLabelStep = createStep(
  "generate-label",
  async (shipment: ShipmentRow, { container }) =>
    advanceShipment(container, shiprocketClient(), shipment, {
      name: "Generating the label",
      done: (row) => row.label_url !== null,
      call: async (courier, row) => {
        const { labelUrl } = await courier.generateLabel(shiprocketShipmentId(row))
        return { label_url: labelUrl, stage: "label_ready" }
      },
    })
)
