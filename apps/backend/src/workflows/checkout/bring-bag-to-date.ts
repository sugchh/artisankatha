import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"

import { readLinePrices } from "../../lib/bag-prices"
import { Refusal } from "../../lib/errors"
import { reworkPromotions, type RunningStep } from "./rework-promotions"

/**
 * Brings a bag to what it comes to today (ADR 0173): the promotions that ended come off it, and each
 * line takes the price that its piece has now, dearer or cheaper. Medusa's own workflow writes the
 * prices, and works the GST, the promotions and the delivery's price out from them. It refuses a bag
 * that has a piece the shop doesn't sell any more as one that sold out is (ADR 0083), and writes nothing
 * then. Like the promotions, it runs under the cart's lock that its caller holds, and isn't undone when
 * the caller refuses the press. Medusa undoes its own half when a step of it fails, and a run after a
 * crash starts from the prices again.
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
