import { IndianPin, type PincodeDTO, type PincodeQueryInput } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { readBag } from "../../../../lib/cash"
import { shownPieces } from "../../../../modules/catalog/load"
import { shiprocketClient } from "../../../../modules/shiprocket/client"
import {
  dispatchDaysMaxOf,
  lookupPincode,
  readDispatchContext,
  type PincodeLookupInput,
} from "../../../../lib/serviceability"

// GET /store/pincodes/:pincode?mode=prepaid|cod&variant_id=&cart_id=: the state, the district,
// whether a courier serves the PIN code, cash on delivery and the delivery promise. The middlewares
// have counted the request for the shopper's address, read the query, and checked that a cart is
// the caller's own; the path's PIN code is read here, with the shared rule. The promise counts the
// longest dispatch lead time among the pieces asked about: the variant chosen on a piece's page,
// read from the catalogue's shown pieces, so a hidden piece's variant counts for nothing; or the
// checkout's bag, whose cash on delivery is then the cash offer's answer over its pieces and its
// total. With neither, a piece ready to ship.
export async function GET(
  req: MedusaRequest<unknown, PincodeQueryInput>,
  res: MedusaResponse<PincodeDTO>
) {
  const pincode = IndianPin.safeParse(req.params.pincode)
  if (!pincode.success) {
    const message = `pincode: ${pincode.error.issues[0]!.message}`
    throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
  }
  const { mode, variant_id: variantIds, cart_id: cartId } = req.validatedQuery
  const [context, asked] = await Promise.all([
    readDispatchContext(req.scope.resolve(ContainerRegistrationKeys.QUERY)),
    cartId ? bagAskedAbout(req.scope, cartId) : variantsAskedAbout(req.scope, variantIds),
  ])
  const input = { pincode: pincode.data, mode, ...context, now: new Date(), ...asked }
  res.json(await lookupPincode(shiprocketClient(), input))
}

type AskedAbout = Pick<PincodeLookupInput, "dispatchDaysMax" | "cod">

async function variantsAskedAbout(
  scope: MedusaContainer,
  variantIds: readonly string[]
): Promise<AskedAbout> {
  const pieces = variantIds.length === 0 ? [] : await shownPieces(scope)
  const asked = pieces.filter((piece) => piece.variants.some(({ id }) => variantIds.includes(id)))
  return { dispatchDaysMax: dispatchDaysMaxOf(asked.map((piece) => piece.facts)) }
}

async function bagAskedAbout(scope: MedusaContainer, cartId: string): Promise<AskedAbout> {
  const bag = await readBag(scope, cartId)
  return {
    dispatchDaysMax: dispatchDaysMaxOf(bag.pieces),
    cod: { pieces: bag.pieces, amount_paise: bag.amount_paise },
  }
}
