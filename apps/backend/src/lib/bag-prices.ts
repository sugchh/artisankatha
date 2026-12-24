import type { Paise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"

import { paiseOf } from "./money"

// What the pieces of a bag cost today (ADR 0173). Medusa writes a piece's price on the bag's line as the
// piece goes in, and keeps it there: a sale that ended, or a price that the operator put right, reaches
// a bag that has the piece only when that line changes, or the place that the bag goes to. The start of
// a payment asks here first, and settle does for a payment that came after its hold.

/** A line of a bag: how many pieces, and what one costs on the line and in the shop today. */
export type LinePrice = Readonly<{ quantity: number; held: Paise; today: Paise }>

/** What Medusa picks a price by, beside how many of the piece a line has: the cart's own values. */
const PRICED_BY = [
  "currency_code",
  "region_id",
  "sales_channel_id",
  "customer_id",
  "email",
  "item_total",
  "total",
  "region.id",
  "customer.id",
  "customer.groups.id",
  "shipping_address.country_code",
  "shipping_address.province",
  "shipping_address.city",
  "shipping_address.postal_code",
] as const

type Linked<T> = T | null | undefined

type CartLine = Readonly<{
  quantity: number
  unit_price: number
  variant?: Linked<
    Readonly<{
      price_set?: Linked<Readonly<{ id: string }>>
      product?: Linked<
        Readonly<{
          status: string
          sales_channels?: Linked<readonly Linked<Readonly<{ id: string }>>[]>
        }>
      >
    }>
  >
}>

/** What Query answers of a cart for this read. */
type CartRow = Readonly<{
  currency_code: string
  sales_channel_id?: string | null
  items?: readonly CartLine[] | null
}>

/**
 * The prices of a bag's lines, or null when the shop doesn't sell one of its pieces any more: the
 * operator unpublished it, took it out of the shop's sales channel, deleted it or the variant in the
 * bag, or left it without a price. Medusa's pricing module picks each price, from what Medusa itself
 * gives it when it writes one on a line. A read: nothing in the bag changes.
 */
export async function readLinePrices(
  container: MedusaContainer,
  cartId: string
): Promise<LinePrice[] | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      ...PRICED_BY,
      "items.quantity",
      "items.unit_price",
      "items.variant.price_set.id",
      "items.variant.product.status",
      "items.variant.product.sales_channels.id",
    ],
    filters: { id: cartId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const { items, ...cart } = (data[0] ?? {}) as unknown as CartRow
  const pricing = container.resolve(Modules.PRICING)
  const lines = await Promise.all(
    (items ?? []).map(async ({ quantity, unit_price, variant }) => {
      const product = variant?.product
      const isShown =
        product?.status === ProductStatus.PUBLISHED &&
        product.sales_channels?.some((channel) => channel?.id === cart.sales_channel_id)
      if (!variant?.price_set || !isShown) return null
      const [price] = await pricing.calculatePrices(
        { id: [variant.price_set.id] },
        { context: { ...cart, quantity } as Record<string, string | number> }
      )
      const today = price?.calculated_amount
      return today == null
        ? null
        : { quantity: Number(quantity), held: paiseOf(unit_price), today: paiseOf(today) }
    })
  )
  return lines.every((line) => line !== null) ? lines : null
}
