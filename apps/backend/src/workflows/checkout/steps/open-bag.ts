import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { allForSale, movedLines, readLinePrices } from "../../../lib/bag-prices"
import { now } from "../../../lib/clock"
import { unlinkDeletedPromotions } from "../../../lib/held-promotions"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import { readAttemptCart } from "../../../modules/checkout/cart"
import { HOLDING_STATUSES, isLiveHold } from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"
import { refreshPrices } from "../bring-bag-to-date"
import { givePromotions } from "../rework-promotions"

export type OpenBagInput = Readonly<{ cart_id: string }>

// A bag brought to today's prices and promotions as its page opens (ADR 0173), under the cart's lock. Pay
// can have started since the caller looked, so a live hold is looked for again here: such a bag stays as
// it is, and so does an order. Medusa's own workflow writes the prices and all that follows from them, but
// refuses a whole bag for one piece that the shop doesn't sell any more. Beside such a piece the others get
// their prices here, and Medusa works the promotions and the delivery out. Their GST waits for Pay, which
// takes the bag only once that piece is out of it, and works it out again. Not undone: each write is right by
// itself, and the next page or press goes on from there.
export const openBagStep = createStep(
  "open-bag",
  async ({ cart_id }: OpenBagInput, { container, ...run }) => {
    const cart = await readAttemptCart(container.resolve(ContainerRegistrationKeys.QUERY), cart_id)
    const held = await container
      .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
      .listPaymentAttempts({ cart_id, status: [...HOLDING_STATUSES] })
    if (cart.completed || held.some((attempt) => isLiveHold(attempt, now()))) {
      return new StepResponse(undefined)
    }
    const { idempotencyKey, transactionId } = run
    const running = { container, idempotencyKey, transactionId: String(transactionId) }
    const lines = await readLinePrices(container, cart_id)
    const moved = movedLines(lines)
    if (moved.length > 0 && allForSale(lines)) {
      await unlinkDeletedPromotions(container, cart_id)
      await refreshPrices(running, cart_id)
      return new StepResponse(undefined)
    }
    if (moved.length > 0) {
      await container
        .resolve(Modules.CART)
        .updateLineItems(moved.map(({ id, today }) => ({ id, unit_price: today / 100 })))
    }
    await givePromotions(running, cart_id)
    return new StepResponse(undefined)
  }
)
