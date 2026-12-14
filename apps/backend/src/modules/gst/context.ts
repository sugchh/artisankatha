import { GST_RATE_CLASSES, paise, type Paise } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { ApplicationMethodTargetType, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { paiseOf } from "../../lib/money"

// What the `gst` provider needs that Medusa doesn't hand a tax provider (ADR 0117): each cart
// line's rate class and one piece's price after its discount, and the warehouse's state. A module
// provider can't query other modules, so the hook in src/workflows/hooks/gst-tax-context.ts reads
// them, and Medusa passes them on as `additional_context.gst`.

export const GST_CONTEXT_KEY = "gst"

const paiseAmount = z.custom<Paise>(
  (value) => Number.isSafeInteger(value) && Number(value) >= 0,
  "a whole, non-negative number of paise"
)

export const GstTaxContext = z.object({
  /** The warehouse's state as its address keeps it ("in-wb"): where the supply starts. */
  stock_province: z.string(),
  /**
   * Every line of the cart, not only the lines one call taxes: Medusa asks about the delivery in a
   * call of its own, and delivery follows the highest rate among the pieces it carries.
   */
  lines: z.array(
    z.object({
      line_item_id: z.string().min(1),
      /** Null when the operator hasn't picked one: a piece is never taxed by guess. */
      gst_rate_class: z.enum(GST_RATE_CLASSES).nullable(),
      /** One piece's tax-inclusive price after the line's discount, for the apparel rule. */
      price_paise: paiseAmount,
    })
  ),
})
export type GstTaxContext = z.infer<typeof GstTaxContext>

/** A cart line as Query reads it: amounts in rupees, a discount as an adjustment on the line. */
export type CartLine = Readonly<{
  id: string
  quantity: BigNumberInput
  unit_price: BigNumberInput
  adjustments: readonly Readonly<{ amount: BigNumberInput; is_tax_inclusive: boolean }>[] | null
}>

/**
 * One piece's tax-inclusive price after its line's discount, in paise: the price the apparel rule
 * judges. The store's discounts include GST, as its prices do. A discount that doesn't would need
 * the very rate this price decides, so it is refused, not misread.
 */
export function piecePricePaise(line: CartLine): Paise {
  const quantity = Number(line.quantity)
  const discount = (line.adjustments ?? []).reduce((sum, adjustment) => {
    if (!adjustment.is_tax_inclusive) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Line ${line.id} carries a tax-exclusive discount, which tax-inclusive prices can't take`
      )
    }
    return sum + paiseOf(adjustment.amount)
  }, 0)
  return paise(Math.round((paiseOf(line.unit_price) * quantity - discount) / quantity))
}

/** A promotion as Medusa saves it: what decides the discounts it gives a cart. */
export type SavedPromotion = Readonly<{
  code: string
  is_tax_inclusive: boolean
  application_method: Readonly<{ target_type: string }> | null
}>

/**
 * Why a promotion would give a cart's lines a discount that piecePricePaise refuses, or undefined
 * when it wouldn't. Admin refuses such a promotion where the operator saves it, not at every cart
 * it matches. A discount on the pieces or the order lands on the lines, and includes GST only when
 * the promotion does, whatever its type: Medusa 2.23 marks a Buy X Get Y discount too (ADR 0117).
 * Free delivery lands on the delivery, which this price never reads.
 */
export function taxExclusiveDiscount(promotion: SavedPromotion): string | undefined {
  const onDelivery =
    promotion.application_method?.target_type === ApplicationMethodTargetType.SHIPPING_METHODS
  return promotion.is_tax_inclusive || onDelivery
    ? undefined
    : `Promotion ${promotion.code} does not include taxes`
}
