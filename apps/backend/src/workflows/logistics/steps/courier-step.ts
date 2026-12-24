import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"

import { assertHeld } from "../../../lib/lease"
import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import type { ShipmentRow } from "../../../modules/logistics/service"
import {
  ShiprocketError,
  type FoundOrder,
  type ShiprocketShipments,
} from "../../../modules/shiprocket/client"

/** What a courier step stores on the row once Shiprocket has answered. */
export type CourierStepResult = Partial<
  Pick<ShipmentRow, "sr_order_id" | "sr_shipment_id" | "awb" | "tracking_url" | "label_url">
> &
  Pick<ShipmentRow, "stage">

/**
 * One Shiprocket call of a shipment: its name as the operator reads a failure, whether the row has
 * passed it, the call, and what it stores when Shiprocket refused it but had already done it.
 */
export type CourierStep = Readonly<{
  name: string
  done: (row: ShipmentRow) => boolean
  call: (courier: ShiprocketShipments, row: ShipmentRow) => Promise<CourierStepResult>
  recover?: (found: FoundOrder, row: ShipmentRow) => CourierStepResult | null
  /**
   * What the operator reads when the order that Shiprocket holds under the reference is another's. The
   * shipment is over then, and the next press books one under the next reference.
   */
  another?: (found: FoundOrder, row: ShipmentRow) => string | null
}>

/**
 * What a call throws that found another's order under the row's reference, in the operator's words. The
 * shipment is over, as when a refused call finds one (`another`).
 */
export class ReferenceTaken extends Error {}

// What every courier step of `prepareShipmentWorkflow` does (ADR 0141). A step the row has passed is
// skipped, so a resume repeats no Shiprocket call that succeeded, and a call that succeeds stores its
// ids and stage and clears the last error. Shiprocket refuses a second AWB or pickup, so one whose
// answer was lost (a timeout, or the client's retry) is refused when it is asked again: a refused step
// first looks the order up under the row's reference, and when Shiprocket already did what the step
// asks, stores that. When the order there is another's, the row is over, since Shiprocket will never
// make an order under its reference (ADR 0171). Any other failure stores which step
// failed and Shiprocket's words as the last error, which the Order operations widget shows beside
// Resume shipment, and refuses the press with the same words. Nothing is compensated: a step
// outside the store is never rolled back.
export async function advanceShipment(
  container: MedusaContainer,
  courier: ShiprocketShipments,
  row: ShipmentRow,
  step: CourierStep
): Promise<StepResponse<ShipmentRow>> {
  if (step.done(row)) return new StepResponse(row)
  const logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
  let result: CourierStepResult
  try {
    // An answer that comes once the press was given up is the next one's to look up.
    result = await step.call(courier, row).finally(assertHeld)
  } catch (error) {
    const over = async (another: string) => {
      const failure = `${step.name} failed: ${another}`
      await logistics.updateShipments({ id: row.id, stage: "cancelled", last_error: failure })
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${failure}.`)
    }
    if (error instanceof ReferenceTaken) return over(error.message)
    if (!(error instanceof ShiprocketError)) throw error
    const found = error.kind === "refused" && step.recover ? await lookUp(courier, row) : null
    const recovered = found && step.recover!(found, row)
    const another = found && !recovered ? step.another?.(found, row) : null
    if (another) return over(another)
    if (!recovered) {
      const failure = `${step.name} failed: ${error.message}`
      await logistics.updateShipments({ id: row.id, last_error: failure })
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${failure.replace(/\.$/, "")}. Press Resume shipment to try again.`
      )
    }
    result = recovered
  }
  return new StepResponse(
    await logistics.updateShipments({ id: row.id, ...result, last_error: null })
  )
}

/** What Shiprocket holds under the row's reference. A lookup that fails finds nothing. */
async function lookUp(courier: ShiprocketShipments, row: ShipmentRow): Promise<FoundOrder | null> {
  try {
    return await courier.findOrder(row.sr_order_ref)
  } catch (error) {
    if (error instanceof ShiprocketError) return null
    throw error
  }
}
