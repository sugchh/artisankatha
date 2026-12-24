import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"

import { readLinePrices } from "../../lib/bag-prices"
import { Refusal } from "../../lib/errors"
import { reworkPromotions, type RunningStep } from "./rework-promotions"

/**
 * Brings a bag to what it comes to today (ADR 0173): the promotions that ended come off it, and each
 * line takes the price that its piece has now, dearer or cheaper. Medusa's own workflow writes the
 * prices, and works the GST, the promotions and the delivery's price out from them. A bag with a piece
 * that the shop doesn't sell any more is refused, in the words for one that sold out (ADR 0083), and
 * nothing is written then.
 *
 * Like the promotions, it runs under the cart's lock that its caller holds, and isn't undone when the
 * caller refuses the press. When a step of Medusa's fails, Medusa puts the prices back. A backend that
 * dies after it wrote them leaves the promotions and the delivery to the writes that Pay makes before
 * each start, which have Medusa work both out again.
 */
export async function bringBagToDate(running: RunningStep, cart_id: string): Promise<void> {
  const { container, idempotencyKey, transactionId } = running
  const prices = await readLinePrices(container, cart_id)
  if (!prices) throw new Refusal("insufficient_inventory")
  await reworkPromotions(running, cart_id)
  if (prices.every(({ held, today }) => held === today)) return
  await refreshCartItemsWorkflow(container).run({
    input: { cart_id, force_refresh: true },
    context: {
      parentStepIdempotencyKey: idempotencyKey,
      transactionId: `${transactionId}-prices`,
    },
  })
}
