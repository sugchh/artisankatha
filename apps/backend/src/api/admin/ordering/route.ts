import type { OrderingBodyOutput, OrderingDTO } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { orderingOf, readStoreRecord } from "../../../lib/ordering"
import { setOrderingWorkflow } from "../../../workflows/set-ordering"

// GET and POST /admin/ordering (ADR 0126): whether the store takes orders, read by Admin's Ordering
// form and saved by it. The middlewares have checked the body.

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<OrderingDTO>) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  res.json(orderingOf((await readStoreRecord(query)).metadata))
}

export async function POST(
  req: AuthenticatedMedusaRequest<OrderingBodyOutput>,
  res: MedusaResponse<OrderingDTO>
) {
  const { result } = await setOrderingWorkflow(req.scope).run({ input: req.validatedBody })
  res.json(orderingOf(result))
}
