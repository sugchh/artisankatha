import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { pressRefund, type RefundPress } from "../../../../../lib/order-refunds"

// POST /admin/payments/:id/refund, in place of Medusa's own route of this address (ADR 0170), which
// sent a refund again whose answer was lost. Medusa's middlewares still run before it: the signed-in
// Admin user, the body's check and the fields to answer. It answers as Medusa's does, the payment as
// it reads now, or in words that Admin shows as they are.
export async function POST(
  req: AuthenticatedMedusaRequest<Omit<RefundPress, "created_by">>,
  res: MedusaResponse
) {
  const id = req.params.id!
  await pressRefund(req.scope, id, { created_by: req.auth_context.actor_id, ...req.validatedBody })
  const { data } = await req.scope
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity: "payment", fields: req.queryConfig.fields, filters: { id } })
  res.status(200).json({ payment: data[0] })
}
