import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, PromotionActions } from "@medusajs/framework/utils"
import { updateCartPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { unlinkDeletedPromotions } from "../../lib/held-promotions"

/** The step this runs in, so that Medusa's workflow keeps to the cart lock that the step's run holds. */
export type RunningStep = Readonly<{
  container: MedusaContainer
  idempotencyKey: string
  transactionId: string
}>

/** What this reads of a cart: whether it is an order already, and whether it has a discount. */
type CartRow = Readonly<{
  completed_at?: Date | string | null
  promotions?: readonly (Readonly<{ code?: string | null }> | null | undefined)[] | null
  items?: Discounted
  shipping_methods?: Discounted
}>
type Discounted =
  readonly (Readonly<{ adjustments?: readonly unknown[] | null }> | null)[] | null | undefined

const hasDiscount = (rows: Discounted) => (rows ?? []).some((row) => row?.adjustments?.length)

/**
 * Has Medusa work a bag's promotions out again (ADR 0173): one that has ended, was used up, is over
 * its budget, was switched off or deleted comes off the bag, and its total follows. It runs under the
 * cart's lock, which its caller holds, and isn't undone when the caller refuses the press: the bag
 * is right from then on, and the shopper's page reads what it comes to. A bag without a discount has
 * nothing to work out.
 */
export async function reworkPromotions(running: RunningStep, cart_id: string): Promise<void> {
  const cart = await readDiscounts(running, cart_id)
  if (!cart || cart.completed_at) return
  if (!hasDiscount(cart.items) && !hasDiscount(cart.shipping_methods)) return
  await workPromotionsOut(running, cart_id, cart)
}

/**
 * The same for a bag whether it has a discount or not, so that it also gets a promotion that began since
 * for every bag that it matches.
 */
export async function givePromotions(running: RunningStep, cart_id: string): Promise<void> {
  const cart = await readDiscounts(running, cart_id)
  if (cart && !cart.completed_at) await workPromotionsOut(running, cart_id, cart)
}

async function readDiscounts(
  { container }: RunningStep,
  cart_id: string
): Promise<CartRow | undefined> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "completed_at",
      "promotions.code",
      "items.adjustments.id",
      "shipping_methods.adjustments.id",
    ],
    filters: { id: cart_id },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data[0] as unknown as CartRow | undefined
}

async function workPromotionsOut(
  { container, idempotencyKey, transactionId }: RunningStep,
  cart_id: string,
  { promotions }: CartRow
): Promise<void> {
  await unlinkDeletedPromotions(container, cart_id)
  const promo_codes = (promotions ?? []).flatMap((one) => (one?.code ? [one.code] : []))
  await updateCartPromotionsWorkflow(container).run({
    input: {
      cart_id,
      promo_codes,
      action: PromotionActions.REPLACE,
      force_refresh_payment_collection: true,
    },
    context: {
      parentStepIdempotencyKey: idempotencyKey,
      transactionId: `${transactionId}-promotions`,
    },
  })
}
