import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { withdrawBooking } from "../../../lib/courier-booking"
import type { ShipmentPlan } from "./read-shipment-plan"

// The unfinished shipment of an order that was edited since (ADR 0171). Shiprocket's order was made
// from the invoice of then, so its courier would collect that amount: it is cancelled at Shiprocket,
// with its AWB, and the row with it, before the invoice is replaced. The next step books a new one
// under the next reference, since Shiprocket refuses one it has had. A row that is cancelled is never
// resumed, so a run that stops after it goes on from there.
export const withdrawOutgrownStep = createStep(
  "withdraw-outgrown-shipment",
  async ({ outgrown }: Pick<ShipmentPlan, "outgrown">, { container }) => {
    if (!outgrown) return new StepResponse(undefined)
    const failure = await withdrawBooking(
      container,
      outgrown,
      (words) =>
        `Cancelling ${outgrown.sr_order_ref} at Shiprocket, for the order as it was before you edited it, failed: ${words}`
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
