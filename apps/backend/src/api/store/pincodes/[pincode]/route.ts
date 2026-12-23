import { IndianPin, type PincodeDTO, type PincodeQueryInput } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { readBag } from "../../../../lib/bag"
import { isCashFull } from "../../../../lib/pay-limits"
import {
  deliveryInputFor,
  lookupPincode,
  type DispatchPiece,
  type PincodeLookupInput,
} from "../../../../lib/serviceability"
import { shownPieces } from "../../../../modules/catalog/load"
import { shiprocketClient } from "../../../../modules/shiprocket/client"

// GET /store/pincodes/:pincode?mode=prepaid|cod&variant_id=&cart_id=: the state, the district,
// whether a courier serves the PIN code, cash on delivery and the delivery promise. The middlewares
// have counted the request for the shopper's address, read the query, and checked that a cart is
// the caller's own; the path's PIN code is read here, with the shared rule. The promise counts the
// longest dispatch lead time among the pieces asked about: the variant chosen on a piece's page,
// read from the catalogue's shown pieces, so a hidden piece's variant counts for nothing; or the
// checkout's bag, whose cash on delivery is then the cash offer's answer over its pieces, its total and
// the cash orders its account has on their way (ADR 0174). With neither, a piece ready to ship.
export async function GET(
  req: MedusaStoreRequest<unknown, PincodeQueryInput>,
  res: MedusaResponse<PincodeDTO>
) {
  const pincode = IndianPin.safeParse(req.params.pincode)
  if (!pincode.success) {
    const message = `pincode: ${pincode.error.issues[0]!.message}`
    throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
  }
  const { mode, variant_id: variantIds, cart_id: cartId } = req.validatedQuery
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { pieces, cod } = cartId
    ? await bagAskedAbout(req.scope, cartId, req.auth_context?.actor_id)
    : await variantsAskedAbout(req.scope, variantIds)
  const input = { ...(await deliveryInputFor(query, { pincode: pincode.data, pieces })), mode, cod }
  res.json(await lookupPincode(shiprocketClient(), input))
}

/** The pieces asked about, and the bag the cash offer judges when the checkout asks. */
type AskedAbout = Readonly<{ pieces: readonly DispatchPiece[]; cod?: PincodeLookupInput["cod"] }>

async function variantsAskedAbout(
  scope: MedusaContainer,
  variantIds: readonly string[]
): Promise<AskedAbout> {
  const pieces = variantIds.length === 0 ? [] : await shownPieces(scope)
  const asked = pieces.filter((piece) => piece.variants.some(({ id }) => variantIds.includes(id)))
  return { pieces: asked.map((piece) => piece.facts) }
}

/** The middleware checked that the bag is the caller's own, so the account it asks for is the bag's. */
async function bagAskedAbout(
  scope: MedusaContainer,
  cartId: string,
  customerId: string | undefined
): Promise<AskedAbout> {
  const [{ pieces, amount_paise }, cash_full] = await Promise.all([
    readBag(scope.resolve(ContainerRegistrationKeys.QUERY), cartId),
    customerId ? isCashFull(scope, customerId) : false,
  ])
  return { pieces, cod: { pieces, amount_paise, cash_full } }
}
