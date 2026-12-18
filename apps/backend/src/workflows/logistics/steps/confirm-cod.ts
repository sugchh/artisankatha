import { MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import type { ShipmentPlan } from "./read-shipment-plan"

export type ConfirmCodInput = { plan: ShipmentPlan; cod_confirmed: boolean }

// A cash order ships only once the operator has confirmed it with the buyer by phone (ADR 0141): the
// dialog's "Confirmed by phone", needed on the first press and kept once as the order's
// `cod_confirmed_at`, so a resume needn't tick it again. A prepaid order passes. The confirmation is
// a fact once made, so a later step's failure doesn't take it back: nothing before the fulfilment
// is compensated.
export const confirmCodStep = createStep(
  "confirm-cod",
  async ({ plan, cod_confirmed }: ConfirmCodInput, { container }) => {
    if (plan.payment_method !== "cod" || plan.cod_confirmed_at) {
      return new StepResponse(plan.cod_confirmed_at)
    }
    if (!cod_confirmed) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Order #${plan.display_id} is cash on delivery: confirm it with the buyer by phone, tick Confirmed by phone, then create the shipment`
      )
    }
    const confirmedAt = now().toISOString()
    await container.resolve(Modules.ORDER).updateOrders(plan.order_id, {
      metadata: { ...plan.metadata, cod_confirmed_at: confirmedAt },
    })
    return new StepResponse(confirmedAt)
  }
)
