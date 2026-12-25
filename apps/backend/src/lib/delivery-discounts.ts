import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { moreFixedDeliveryDiscount, type SavedPromotion } from "../modules/gst/context"

/**
 * Refuses promotions that take a fixed amount off the delivery, each named by its problem, with what
 * to do in their place: Medusa takes such an amount off before GST, and so more than it says (ADR
 * 0194).
 */
export function refuseFixedDeliveryDiscounts(problems: readonly string[]): void {
  if (problems.length === 0) return
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `${problems.join("; ")}. Medusa takes that off before GST, so the shopper would get more ` +
      `off than it says: use Percentage instead, where 100 is free delivery (Admin, Promotions)`
  )
}

/**
 * Refuses an operator's change to a promotion that would have it take a fixed amount off the
 * delivery, or a bigger one. It runs before Medusa's own route, since Medusa's hook on an update sees
 * only what was saved, and one from before this rule must still be ended or made smaller.
 */
export async function refuseMoreOffDelivery(
  req: MedusaRequest<Partial<SavedPromotion>>,
  _res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> {
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "promotion",
    fields: [
      "code",
      "status",
      "application_method.target_type",
      "application_method.type",
      "application_method.value",
    ],
    filters: { id: req.params.id! },
  })
  const before = data[0] as unknown as SavedPromotion | undefined
  if (before) {
    const change = req.validatedBody ?? req.body
    const application_method = { ...before.application_method!, ...change.application_method }
    const problem = moreFixedDeliveryDiscount(before, { ...before, ...change, application_method })
    refuseFixedDeliveryDiscounts(problem ? [problem] : [])
  }
  next()
}
