import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { courierStatusFamily, type AppliedTrackingPlan } from "../../../modules/logistics/tracking"
import { shiprocketClient } from "../../../modules/shiprocket/client"

export type ConfirmTrackingInput = {
  awb: string
  /** The label the webhook carried. */
  label: string
  family: NonNullable<AppliedTrackingPlan["confirm"]>
}

// Delivered and RTO delivered move the order only once Shiprocket's tracking read says the same
// (ADR 0143), because the webhook carries no signature: "Get Tracking through AWB" must report a
// label of the same family, in whatever spelling it uses.
export const confirmTrackingStep = createStep(
  "confirm-tracking",
  async ({ awb, label, family }: ConfirmTrackingInput) => {
    const status = await shiprocketClient().trackingStatus(awb)
    if (status === null || courierStatusFamily(status) !== family) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Shiprocket's tracking does not confirm ${label} for AWB ${awb}: it reads ${status ?? "no status yet"}`
      )
    }
    return new StepResponse(status)
  }
)
