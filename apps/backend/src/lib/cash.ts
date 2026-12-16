import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { requireDeliveryAddress } from "./addresses"
import { readBag } from "./bag"
import { codEligibility } from "./cod-offer"
import { Refusal } from "./errors"
import { refuseWhilePaused } from "./ordering"
import { refuseUnservedBag } from "./serviceability"

/**
 * Refuses a cash order of this cart (ADR 0100). The rule reads the cart itself, since the reads of
 * the cart before it hold no facts. While ordering is paused it refuses every bag. It needs the
 * delivery address, and asks the courier about its PIN code at each press: a PIN code no courier
 * serves is refused whichever way the shopper pays, and then the cash rules run in turn, the
 * courier's answer among them. A courier that can't be asked vouches for nothing, so cash waits.
 */
export async function refuseCash(scope: MedusaContainer, cartId: string): Promise<void> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  await refuseWhilePaused(query)
  const bag = await readBag(query, cartId)
  const { postal_code, phone } = requireDeliveryAddress(bag.address)
  const serviceability = await refuseUnservedBag(query, {
    pincode: postal_code,
    pieces: bag.pieces,
  })
  const verdict = codEligibility({ ...bag, phone, serviceability })
  if (!verdict.eligible) throw new Refusal(verdict.reason)
}
