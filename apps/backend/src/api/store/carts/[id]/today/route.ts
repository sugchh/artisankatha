import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"
import { refetchCart } from "@medusajs/medusa/api/store/carts/helpers"

import { openBag } from "../../../../../workflows/checkout/open-bag"

// POST /store/carts/:id/today: what the storefront asks as /bag or /checkout opens (ADR 0173). It brings
// a bag that nobody pays for to today's prices and promotions, and answers it as Medusa's own read does,
// with the same fields. The rule of every cart's route has checked whose bag it is (ADR 0098).
export async function POST(
  req: MedusaStoreRequest<unknown, HttpTypes.SelectParams>,
  res: MedusaResponse<HttpTypes.StoreCartResponse>
) {
  const id = req.params.id!
  await openBag(req.scope, id)
  res.json({ cart: await refetchCart(id, req.scope, req.queryConfig.fields) })
}
