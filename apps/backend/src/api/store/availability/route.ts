import type { AvailabilityDTO, AvailabilityQueryInput } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { loadShownPieces, productIdsOfVariants } from "../../../modules/catalog/load"
import { availabilityDto } from "../../../modules/catalog/resolver"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import { now } from "../../../modules/checkout/clock"
import { readLiveHolds } from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"

// GET /store/availability, as the shared AvailabilityQuery and AvailabilityResponse describe it.
// The middlewares have read the query and checked that a cart named in it is the caller's own.
// It reads Postgres at each request, never the catalogue's copy.
export async function GET(
  req: MedusaRequest<unknown, AvailabilityQueryInput>,
  res: MedusaResponse<AvailabilityDTO>
) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const checkout = req.scope.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const { variant_id: variantIds, cart_id: viewerCartId } = req.validatedQuery
  const [productIds, holds] = await Promise.all([
    productIdsOfVariants(query, variantIds),
    readLiveHolds(checkout, { now: now(), viewerCartId }),
  ])
  const pieces = productIds.length === 0 ? [] : await loadShownPieces(query, { productIds, holds })
  res.json(availabilityDto(variantIds, pieces))
}
