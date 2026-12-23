import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import { ShiprocketError, shiprocketClient } from "../../../modules/shiprocket/client"
import type { ShipmentPlan } from "./read-shipment-plan"

// The unfinished shipment of an order that was edited since (ADR 0171). Shiprocket's order was made
// from the invoice of then, so its courier would collect that amount: it is cancelled at Shiprocket,
// with its AWB, and the row with it, before the invoice is replaced. The next step books a new one
// under the next reference, since Shiprocket refuses one it has had. A row that is cancelled is never
// resumed, so a run that stops after it goes on from there. Refused at Shiprocket, the step looks the
// order up: one that is cancelled already, by a run that stopped before it wrote the row, is found no
// more.
export const withdrawOutgrownStep = createStep(
  "withdraw-outgrown-shipment",
  async ({ outgrown }: Pick<ShipmentPlan, "outgrown">, { container }) => {
    if (!outgrown) return new StepResponse(undefined)
    const logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    const { id, sr_order_id, sr_order_ref } = outgrown
    if (sr_order_id) {
      const courier = shiprocketClient()
      try {
        await courier.cancelOrder(sr_order_id).catch(async (error: unknown) => {
          const refused = error instanceof ShiprocketError && error.kind === "refused"
          if (!refused || (await courier.findOrder(sr_order_ref)) !== null) throw error
        })
      } catch (error) {
        if (!(error instanceof ShiprocketError)) throw error
        const failure = `Cancelling ${sr_order_ref} at Shiprocket, for the order as it was before you edited it, failed: ${error.message.replace(/\.$/, "")}`
        await logistics.updateShipments({ id, last_error: failure })
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `${failure}. Press Resume shipment to try again.`
        )
      }
    }
    await logistics.updateShipments({ id, stage: "cancelled", last_error: null })
    return new StepResponse(undefined)
  }
)
