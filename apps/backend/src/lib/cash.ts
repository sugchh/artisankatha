import type { PaymentProvider } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { requireDeliveryAddress } from "./addresses"
import { readBag } from "./bag"
import { codEligibility, type ServiceabilityAnswer } from "./cod-offer"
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
  await refuseWhilePaused(scope.resolve(ContainerRegistrationKeys.QUERY))
  await refuseUndeliverablePayment(scope, cartId, "cod")
}

/**
 * The courier's answer for the bag's delivery PIN code as a payment starts (ADR 0137), which the
 * start freezes as the order's delivery promise. A PIN code no courier serves is refused either
 * way. Cash then meets the cash rules over the same answer; paying online goes on while the courier
 * can't be asked, without a promise.
 */
export async function refuseUndeliverablePayment(
  scope: MedusaContainer,
  cartId: string,
  provider: PaymentProvider
): Promise<ServiceabilityAnswer> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const bag = await readBag(query, cartId)
  const { postal_code, phone } = requireDeliveryAddress(bag.address)
  const serviceability = await refuseUnservedBag(query, {
    pincode: postal_code,
    pieces: bag.pieces,
  })
  if (provider === "cod") {
    const verdict = codEligibility({ ...bag, phone, serviceability })
    if (!verdict.eligible) throw new Refusal(verdict.reason)
  }
  return serviceability
}
