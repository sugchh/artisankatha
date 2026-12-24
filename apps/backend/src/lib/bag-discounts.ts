import type { ComputeActionContext, MedusaContainer } from "@medusajs/framework/types"
import { ComputedActions, ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { paiseOf } from "./money"

// Whether a bag has the discounts that Medusa would give it now (ADR 0173). Medusa works a bag's
// promotions out only as the bag changes, and writes each discount again as it does, the same or not. A
// page that opens asks here first, so it writes nothing while nothing moved.

/**
 * What Medusa works promotions out from, as its own refresh of a cart reads it (2.23.1, cart/utils/fields,
 * which it doesn't export). One that is missing here could only have a bag written again to no end, or
 * leave a promotion that has just begun to the shopper's press of Pay.
 */
const PROMOTED_BY = [
  "id",
  "email",
  "currency_code",
  "subtotal",
  "item_total",
  "item_subtotal",
  "original_item_total",
  "original_item_subtotal",
  "shipping_subtotal",
  "total",
  "region_id",
  "sales_channel_id",
  "customer_id",
  "region.*",
  "customer.*",
  "customer.groups.*",
  "shipping_address.*",
  "items.*",
  "items.adjustments.*",
  "items.tax_lines.*",
  "items.product.id",
  "items.product.is_giftcard",
  "items.product.collection_id",
  "items.product.categories.id",
  "items.product.tags.id",
  "items.product.type_id",
  "items.variant.id",
  "items.variant.product.id",
  "shipping_methods.*",
  "shipping_methods.adjustments.*",
  "shipping_methods.tax_lines.*",
  "shipping_methods.shipping_option.shipping_option_type_id",
  "shipping_methods.shipping_option.shipping_profile_id",
  "promotions.code",
] as const

type Amount = Parameters<typeof paiseOf>[0]
type Discounted = Readonly<{
  id: string
  adjustments?: readonly (Readonly<{ code?: string | null; amount: Amount }> | null)[] | null
}>

/** What Query answers of a cart for this read, beside what only the promotion module reads. */
type CartRow = Readonly<{
  items?: readonly Discounted[] | null
  shipping_methods?: readonly Discounted[] | null
  promotions?: readonly (Readonly<{ code?: string | null }> | null)[] | null
}>

/** One discount as a line of text: what it is on, its promotion and its paise. */
const discount = (on: string, code: string | null | undefined, amount: Amount) =>
  `${on} ${code} ${paiseOf(amount)}`

/** A read: Medusa's promotion module says what a bag would get now, and nothing is written. */
export async function hasTodaysDiscounts(
  container: MedusaContainer,
  cartId: string
): Promise<boolean> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [...PROMOTED_BY],
    filters: { id: cartId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const cart = data[0] as unknown as CartRow | undefined
  if (!cart) return true
  const has = [...(cart.items ?? []), ...(cart.shipping_methods ?? [])].flatMap(
    ({ id, adjustments }) =>
      (adjustments ?? []).flatMap((one) => (one ? [discount(id, one.code, one.amount)] : []))
  )
  const codes = (cart.promotions ?? []).flatMap((one) => (one?.code ? [one.code] : []))
  const actions = await container
    .resolve(Modules.PROMOTION)
    .computeActions(codes, cart as unknown as ComputeActionContext)
  const gets = actions.flatMap((action) => {
    if (action.action === ComputedActions.ADD_ITEM_ADJUSTMENT && "item_id" in action) {
      return [discount(action.item_id, action.code, action.amount)]
    }
    if (
      action.action === ComputedActions.ADD_SHIPPING_METHOD_ADJUSTMENT &&
      "shipping_method_id" in action
    ) {
      return [discount(action.shipping_method_id, action.code, action.amount)]
    }
    return []
  })
  return has.sort().join() === gets.sort().join()
}
