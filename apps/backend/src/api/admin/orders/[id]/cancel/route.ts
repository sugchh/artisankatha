import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { pressCancel } from "../../../../../lib/order-refunds"

// POST /admin/orders/:id/cancel, in place of Medusa's own route of this address (ADR 0191), which
// met a refund of the same order halfway, and could never be pressed again once it had stopped
// halfway itself. Medusa's middlewares still run before it. It answers as Medusa's does: the order as
// it reads now.
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const id = req.params.id!
  await pressCancel(req.scope, id, req.auth_context.actor_id)
  const { data } = await req.scope
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity: "order", fields: req.queryConfig.fields, filters: { id } })
  res.status(200).json({ order: data[0] })
}
