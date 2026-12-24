import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import { hasTodaysDiscounts } from "../../lib/bag-discounts"
import { movedLines, readLinePrices } from "../../lib/bag-prices"
import { now } from "../../lib/clock"
import { CHECKOUT_MODULE } from "../../modules/checkout"
import { settleableAt } from "../../modules/checkout/attempt"
import { readAttemptCart } from "../../modules/checkout/cart"
import { mayBePaid } from "../../modules/checkout/gateway"
import { isLiveHold } from "../../modules/checkout/holds"
import type CheckoutModuleService from "../../modules/checkout/service"
import { openBagStep, type OpenBagInput } from "./steps/open-bag"

/** How long a page waits for a bag that something else changes, in seconds: it shows it as it is then. */
const LOCK_TIMEOUT_S = 1
const LOCK_TTL_S = 30

/** The bag brought to today's prices and promotions, under Medusa's cart lock, whose key is its id. */
export const openBagWorkflow = createWorkflow("open-bag", function (input: OpenBagInput) {
  acquireLockStep({ key: input.cart_id, timeout: LOCK_TIMEOUT_S, ttl: LOCK_TTL_S })
  openBagStep(input)
  releaseLockStep({ key: input.cart_id })
  return new WorkflowResponse(input)
})

/**
 * What /bag and /checkout ask as they open (ADR 0194): a bag that nobody pays for comes to today's prices
 * and promotions, before the shopper reads it. Pay looks again by itself, whatever this did.
 *
 * It writes nothing, and takes no lock, while nothing moved. A bag that is being paid for stays as it is,
 * since a payment is for one total: while a hold runs, whichever tab started it, and after it for as long as
 * Razorpay has a payment that is on its way, or can't say. A bag that something else is changing is left
 * to that.
 */
export async function openBag(container: MedusaContainer, cart_id: string): Promise<void> {
  const [cart, lines, hasDiscounts] = await Promise.all([
    readAttemptCart(container.resolve(ContainerRegistrationKeys.QUERY), cart_id),
    readLinePrices(container, cart_id),
    hasTodaysDiscounts(container, cart_id),
  ])
  if (cart.completed || (movedLines(lines).length === 0 && hasDiscounts)) return
  if (await isBeingPaidFor(container, cart_id)) return
  try {
    await openBagWorkflow(container).run({ input: { cart_id } })
  } catch (error) {
    // What Medusa says of a lock that is held past the wait.
    if ((error as Readonly<{ type?: unknown }>).type !== MedusaError.Types.CONFLICT) throw error
  }
}

async function isBeingPaidFor(container: MedusaContainer, cart_id: string): Promise<boolean> {
  const at = now()
  const attempts = await container
    .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    .listPaymentAttempts({ cart_id, provider: "razorpay" })
  if (attempts.some((attempt) => isLiveHold(attempt, at))) return true
  // A payment for an attempt that a newer Pay replaced goes back, whatever the bag comes to.
  const open = attempts.filter(
    (attempt) => attempt.end_reason !== "superseded" && settleableAt(attempt, at)
  )
  return (await Promise.all(open.map((attempt) => mayBePaid(attempt)))).some(Boolean)
}
