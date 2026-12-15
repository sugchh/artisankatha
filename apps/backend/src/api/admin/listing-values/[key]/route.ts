import type {
  ChangeListingValueOutput,
  ListingValueAnswer,
  ListingValueDeleted,
} from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  changeListingValueWorkflow,
  deleteListingValueWorkflow,
} from "../../../../workflows/catalog/listing-values"

// POST and DELETE /admin/listing-values/:key (ADR 0122): new words for a value, retired or brought
// back, and a value no piece has deleted. A key the store doesn't have answers 404.

export async function POST(
  req: AuthenticatedMedusaRequest<ChangeListingValueOutput>,
  res: MedusaResponse<ListingValueAnswer>
) {
  const { result } = await changeListingValueWorkflow(req.scope).run({
    input: { key: req.params.key, change: req.validatedBody },
  })
  res.json({ value: result })
}

export async function DELETE(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<ListingValueDeleted>
) {
  const { key } = req.params
  await deleteListingValueWorkflow(req.scope).run({ input: { key } })
  res.json({ id: key, object: "listing_value", deleted: true })
}
