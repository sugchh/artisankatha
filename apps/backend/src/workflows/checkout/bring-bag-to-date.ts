import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"

import { allForSale, movedLines, readLinePrices } from "../../lib/bag-prices"
import { pieceGone } from "../../lib/errors"
import { reworkPromotions, type RunningStep } from "./rework-promotions"

/**
 * Brings a bag to what it comes to today (ADR 0194): the promotions that ended come off it, and each
 * line takes the price that its piece has now, dearer or cheaper. Medusa's own workflow writes the
 * prices, and works the GST, the promotions and the delivery's price out from them. A bag with a piece
 * that the shop doesn't sell any more is refused, in the words for one that sold out, and nothing is
 * written then.
 *
 * Like the promotions, it runs under the cart's lock that its caller holds, and isn't undone when the
 * caller refuses the press. When a step of Medusa's fails, Medusa puts the prices back. A backend that
 * dies after it wrote them leaves the promotions and the delivery to the writes that Pay makes before
 * each start, which have Medusa work both out again.
 */
export async function bringBagToDate(running: RunningStep, cart_id: string): Promise<void> {
  const lines = await readLinePrices(running.container, cart_id)
  if (!allForSale(lines)) throw pieceGone()
  await reworkPromotions(running, cart_id)
  if (movedLines(lines).length > 0) await refreshPrices(running, cart_id)
}

/** Has Medusa write today's price on every line of a bag, and work out all that follows from it. */
export async function refreshPrices(
  { container, idempotencyKey, transactionId }: RunningStep,
  cart_id: string
): Promise<void> {
  await refreshCartItemsWorkflow(container).run({
    input: { cart_id, force_refresh: true },
    context: {
      parentStepIdempotencyKey: idempotencyKey,
      transactionId: `${transactionId}-prices`,
    },
  })
}
