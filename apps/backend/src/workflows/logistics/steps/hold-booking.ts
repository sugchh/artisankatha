import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { assertHeld } from "../../../lib/lease"
import { openChangeOf } from "../../../lib/open-changes"
import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import type { ShipmentRow } from "../../../modules/logistics/service"
import { ShiprocketError, shiprocketClient } from "../../../modules/shiprocket/client"
import type { ShipmentPlan } from "./read-shipment-plan"

export type HoldBookingInput = { plan: ShipmentPlan; shipment: ShipmentRow }

// Between the courier's booking and Medusa's fulfilment (ADR 0171). The operator can open a change of
// the order while the courier is being booked, and Medusa refuses the fulfilment then. Asked first, the
// press stops with the courier kept, and the next one goes on with it.
//
// Whatever else fails in the fulfilment, Medusa undoes it, and with it cancels the courier through the
// provider. The fulfilment is then the order's no more, so nothing on it says that the courier is gone.
// This step's compensation runs after that one, asks Shiprocket, and ends the row, so the next press
// books anew. While Shiprocket can't be asked the row stays, and the next press asks before it goes on
// with it (`read-shipment-plan`).
export const holdBookingStep = createStep(
  "hold-booking",
  async ({ plan, shipment }: HoldBookingInput, { container }) => {
    const open = await openChangeOf(container, plan.order_id)
    if (open) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order #${plan.display_id} has ${open} that isn't finished, so its parcel isn't either. The courier is booked as ${shipment.sr_order_ref}. Confirm it or cancel it in Admin first, then press Resume shipment.`
      )
    }
    // Its money may have gone back since, and another press may be making the same fulfilment.
    assertHeld()
    return new StepResponse(undefined, shipment)
  },
  async (shipment, { container }) => {
    if (!shipment?.sr_order_id) return
    const cancelled = await shiprocketClient()
      .isCancelled(shipment.sr_order_ref, shipment.sr_order_id)
      .catch((error: unknown) => {
        if (error instanceof ShiprocketError) return false
        throw error
      })
    if (!cancelled) return
    await container.resolve<LogisticsModuleService>(LOGISTICS_MODULE).updateShipments({
      id: shipment.id,
      stage: "cancelled",
      last_error: `Creating the fulfilment failed, and the courier ${shipment.sr_order_ref} was cancelled with it`,
    })
  }
)
