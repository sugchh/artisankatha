import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import type { AppliedTrackingPlan } from "../../../modules/logistics/tracking"

export type RecordTrackingStatusInput = Pick<AppliedTrackingPlan, "record" | "stage"> & {
  shipment_id: string
  label: string
  /** When the courier reported it, as an ISO instant. */
  at: string
  /** The start of the parcel's way back, as an ISO instant, or null when it stays as it is. */
  returning_at: string | null
}

// No compensation: this is the workflow's last write, and nothing after it can fail. When its own answer
// is lost, Medusa undoes what the scan moved and the status stays, which `planTrackingEvent` looks for.
export const recordTrackingStatusStep = createStep(
  "record-tracking-status",
  async (input: RecordTrackingStatusInput, { container }) => {
    await container.resolve<LogisticsModuleService>(LOGISTICS_MODULE).updateShipments({
      id: input.shipment_id,
      ...(input.record
        ? { last_status_label: input.label, last_status_at: new Date(input.at) }
        : {}),
      ...(input.returning_at ? { returning_at: new Date(input.returning_at) } : {}),
      ...(input.stage ? { stage: input.stage } : {}),
    })
    return new StepResponse(undefined)
  }
)
