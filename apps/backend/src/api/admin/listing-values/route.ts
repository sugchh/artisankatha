import type { ListingValueAnswer, ListingValuesDTO, NewValue } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { countPieces, readOwnValues } from "../../../modules/catalog/listing-values"
import { addListingValueWorkflow } from "../../../workflows/catalog/listing-values"

// GET and POST /admin/listing-values, for Admin's Listing values page (ADR 0122): the store's own
// values, each with how many pieces have it, and a value to add. The middleware has checked the
// body against the shared schema.

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<ListingValuesDTO>) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const [own, pieces] = await Promise.all([readOwnValues(query), countPieces(query)])
  res.json({ values: own.map((value) => ({ ...value, pieces: pieces.get(value.key) ?? 0 })) })
}

export async function POST(
  req: AuthenticatedMedusaRequest<NewValue>,
  res: MedusaResponse<ListingValueAnswer>
) {
  const { result } = await addListingValueWorkflow(req.scope).run({ input: req.validatedBody })
  res.json({ value: result })
}
