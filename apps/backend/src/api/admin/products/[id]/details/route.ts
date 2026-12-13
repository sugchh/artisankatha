import {
  ProductDetailsV1,
  type ProductDetailsBodyOutput,
  type ProductDetailsDTO,
} from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { upsertProductDetailsWorkflow } from "../../../../../workflows/catalog/upsert-product-details"

// GET and POST /admin/products/:id/details, the facts form's one route (ADR 0111). The middleware
// has checked a save's body against the shared ProductDetailsBody, and a save runs the one facts
// workflow. Both methods answer the shared DTO: the piece's variants with their SKUs, and its saved
// facts.

/** What the route reads of a product. Medusa's generated types know it after `medusa develop`. */
type ProductRow = {
  id: string
  variants: { id: string; title: string; sku: string | null }[]
  product_details: Record<string, unknown> | null
}

async function readProductDetails(
  scope: MedusaContainer,
  productId: string
): Promise<ProductDetailsDTO> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "variants.id", "variants.title", "variants.sku", "product_details.*"],
    filters: { id: productId },
  })
  const product = data[0] as ProductRow | undefined
  if (!product) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product with id: ${productId} was not found`
    )
  }
  // A row the schema no longer accepts reads as no facts, so the form starts again from the
  // defaults rather than show a value the save would refuse.
  const facts = ProductDetailsV1.safeParse(product.product_details)
  return {
    product_id: product.id,
    variants: product.variants.map(({ id, title, sku }) => ({ id, title, sku })),
    details: facts.success ? facts.data : null,
  }
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<ProductDetailsDTO>) {
  res.json(await readProductDetails(req.scope, req.params.id))
}

export async function POST(
  req: AuthenticatedMedusaRequest<ProductDetailsBodyOutput>,
  res: MedusaResponse<ProductDetailsDTO>
) {
  const { details, variants } = req.validatedBody
  await upsertProductDetailsWorkflow(req.scope).run({
    input: { product_id: req.params.id, details, variants },
  })
  res.json(await readProductDetails(req.scope, req.params.id))
}
