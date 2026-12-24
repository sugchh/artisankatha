import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { goesOut } from "../../../../../lib/answered"
import { pressRefund, type RefundPress } from "../../../../../lib/order-refunds"

// POST /admin/payments/:id/refund, in place of Medusa's own route of this address (ADR 0170), which
// sent a refund again whose answer was lost. Medusa's middlewares still run before it: the signed-in
// Admin user, the body's check and the fields to answer. It answers as Medusa's does, the payment as
// it reads now, or in words that Admin shows as they are.
export async function POST(
  req: AuthenticatedMedusaRequest<Omit<RefundPress, "created_by">>,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  const id = req.params.id!
  const press = { created_by: req.auth_context.actor_id, ...req.validatedBody }
  await pressRefund(req.scope, id, press, async (error) => {
    const out = goesOut(res)
    if (error) next(error)
    else {
      const { data } = await req.scope
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({ entity: "payment", fields: req.queryConfig.fields, filters: { id } })
      res.status(200).json({ payment: data[0] })
    }
    return out
  })
}
