import type { ProductDetailsBodyOutput, ProductDetailsDTO } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { readProductDetails } from "../../../../../modules/catalog/readiness"
import { upsertProductDetailsWorkflow } from "../../../../../workflows/catalog/upsert-product-details"

// GET and POST /admin/products/:id/details, the facts form's one route (ADR 0111). The middleware
// has checked a save's body against the shared productDetailsBodyFor, and a save runs the one facts
// workflow. Both methods answer the shared DTO: the piece's variants with their SKUs, its
// photographs, its saved facts, and its readiness with the SKUs it suggests (ADR 0114).

async function answer(scope: MedusaContainer, productId: string): Promise<ProductDetailsDTO> {
  const dto = await readProductDetails(scope.resolve(ContainerRegistrationKeys.QUERY), productId)
  if (!dto) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product with id: ${productId} was not found`
    )
  }
  return dto
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<ProductDetailsDTO>) {
  res.json(await answer(req.scope, req.params.id))
}

export async function POST(
  req: AuthenticatedMedusaRequest<ProductDetailsBodyOutput>,
  res: MedusaResponse<ProductDetailsDTO>
) {
  const { details, variants } = req.validatedBody
  await upsertProductDetailsWorkflow(req.scope).run({
    input: { product_id: req.params.id, details, variants },
  })
  res.json(await answer(req.scope, req.params.id))
}
