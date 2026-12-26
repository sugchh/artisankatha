import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"

import { closeAccount } from "../../../../lib/close-account"

// DELETE /admin/customers/:id, in place of Medusa's own route of this address (ADR 0215), which only marked
// the customer as deleted and left one of its sign-ins. Medusa's middlewares still run before it, and its
// other routes of the address stay. It answers as Medusa's does.
export async function DELETE(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<HttpTypes.AdminCustomerDeleteResponse>
) {
  const id = req.params.id!
  await closeAccount(req.scope, id)
  res.status(200).json({ id, object: "customer", deleted: true })
}
