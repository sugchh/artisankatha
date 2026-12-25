import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { withdrawBooking } from "../../../lib/courier-booking"
import type { ShipmentPlan } from "./read-shipment-plan"

// The unfinished shipment that a press can't go on with (ADR 0192). Of an order that was edited since,
// Shiprocket's order was made from the invoice of then, so its courier would collect that amount: it is
// cancelled at Shiprocket, with its AWB, and the row with it, before the invoice is replaced. One that
// Shiprocket has cancelled already ends the same way. The next step books a new one under the next
// reference, since Shiprocket makes one order for each. A row that is cancelled is never resumed, so a run
// that stops after it goes on from there.
export const endOldShipmentStep = createStep(
  "end-old-shipment",
  async ({ over }: Pick<ShipmentPlan, "over">, { container }) => {
    if (!over) return new StepResponse(undefined)
    const failure = await withdrawBooking(
      container,
      over,
      (words) =>
        `Cancelling ${over.sr_order_ref} at Shiprocket, to book this order anew, failed: ${words}`
    )
    if (failure) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${failure}. Press Resume shipment to try again.`
      )
    }
    return new StepResponse(undefined)
  }
)
