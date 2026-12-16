import type { StorefrontDTO } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { readStoreRecord, storefrontOf } from "../../../lib/ordering"

// GET /store/storefront: what every page of the shop needs from the store's own record, its name
// and whether ordering is paused (ADR 0126). The storefront keeps the answer until the store
// changes.
export async function GET(req: MedusaRequest, res: MedusaResponse<StorefrontDTO>) {
  res.json(storefrontOf(await readStoreRecord(req.scope.resolve(ContainerRegistrationKeys.QUERY))))
}
