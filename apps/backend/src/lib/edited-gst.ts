import {
  formatINR,
  gstRateBp,
  percentFromRateBp,
  toPaise,
  type GstRateClass,
  type Paise,
} from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { linesAsBought } from "./edited-discounts"

// An edit that would move a piece to another GST rate (ADR 0194). Apparel is taxed at 5% up to a price
// and at 18% above it, by what one piece costs after its discount (ADR 0117). A piece that an edit adds
// can cost the full price, and lift what each costs past that limit. The order keeps the tax lines that
// it was placed with, so its invoice would say 5% where 18% is due, and the store would owe the rest.
// Such an edit is refused, at the number and again as it is confirmed. Both rates are those of the day
// the order was placed, so a change of the law since then blocks no edit.

/** A line at some moment: the price of a piece in rupees, and what is off all its pieces together. */
type PricedLine = Readonly<{
  unit_price: BigNumberInput
  quantity: BigNumberInput
  adjustments?: readonly (Readonly<{ amount: BigNumberInput }> | null)[] | null
}>

/** A line of an order that an edit changes. */
export type EditedLine = Readonly<{
  name: string
  /** Null for a piece that has none any more, and for one that left the catalogue. */
  gst_rate_class: GstRateClass | null
  bought: PricedLine
  edited: PricedLine
}>

/** Why an edit can't leave a line as it would, in the operator's words, or null when it can. */
export function whyAnotherGstRate(
  { name, gst_rate_class, bought, edited }: EditedLine,
  placedAt: Date
): string | null {
  // Without a class there is no rate to compare, and a line that is taken out has no price.
  if (!gst_rate_class || Number(edited.quantity) === 0) return null
  const price = pieceOf(edited)
  const rateAt = (one: Paise) => gstRateBp(gst_rate_class, one, placedAt)
  const [before, after] = [rateAt(pieceOf(bought)), rateAt(price)]
  if (before === after) return null
  return (
    `With ${Number(edited.quantity)} of them, each ${name} would cost ${formatINR(price)}, which is ` +
    `taxed at ${percentFromRateBp(after)}%. This order was placed with ${percentFromRateBp(before)}% ` +
    "GST on it, and an edit doesn't change that, so its invoice would be wrong. Nothing was saved. " +
    "Leave this piece as it was bought, and have the shopper order the others in an order of their own."
  )
}

/**
 * What one piece of a line costs after its discount. The part of a discount that a piece has is a
 * division, so it is taken to a millionth of a rupee before it is rounded to paise: a price never reads
 * as two, one each side of the limit.
 */
function pieceOf({ unit_price, quantity, adjustments }: PricedLine): Paise {
  const off = (adjustments ?? []).reduce((sum, one) => sum + Number(one?.amount ?? 0), 0)
  const rupees = Number((Number(unit_price) - off / Number(quantity)).toFixed(6))
  return toPaise(Math.max(0, rupees))
}

/** An order as this reads it: when it was placed, and each line's piece with its class. */
type PlacedOrder = Readonly<{
  created_at: string | Date
  items: readonly (Readonly<{
    id: string
    title: string
    product_title?: string | null
    product?: Readonly<{
      product_details?: Readonly<{ gst_rate_class?: GstRateClass | null }> | null
    }> | null
  }> | null)[]
}>

/**
 * Refuses an open edit that would leave a line at another GST rate than the one it was bought at. Its
 * caller has shared the edited lines' discounts, and holds the lock that Medusa's workflows of an edit
 * take.
 */
export async function refuseAnotherGstRate(
  container: MedusaContainer,
  orderId: string
): Promise<void> {
  const { items } = await container.resolve(Modules.ORDER).previewOrderChange(orderId)
  // Medusa hands each line that the edit touches the edit's own actions on it. Its type leaves them out.
  const lines = (items ?? []) as unknown as (PricedLine & { id: string; actions?: unknown[] })[]
  const edited = lines.filter(({ actions }) => actions?.length)
  if (edited.length === 0) return
  const [{ data }, bought] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: [
        "created_at",
        "items.id",
        "items.title",
        "items.product_title",
        "items.product.product_details.gst_rate_class",
      ],
      filters: { id: orderId },
    }),
    linesAsBought(
      container,
      edited.map(({ id }) => id)
    ),
  ])
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as PlacedOrder
  for (const line of edited) {
    const item = order.items.find((one) => one?.id === line.id)
    const before = bought.get(line.id)
    if (!item || !before) continue
    const why = whyAnotherGstRate(
      {
        name: item.product_title ?? item.title,
        gst_rate_class: item.product?.product_details?.gst_rate_class ?? null,
        ...{ bought: before, edited: line },
      },
      new Date(order.created_at)
    )
    if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
  }
}
