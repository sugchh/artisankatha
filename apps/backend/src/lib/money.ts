import { toPaise, type Paise } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"

/**
 * An amount as Medusa keeps it, in rupees, in the paise that the store counts. It rounds the number
 * that the Store API sends a page for the same amount, so the two are never a paisa apart (ADR 0173).
 * Medusa's own decimals would be: a price that includes GST is divided by the tax and multiplied
 * again, and half a paisa comes back as 1148.12499999999999999, which rounds down.
 */
export function paiseOf(rupees: BigNumberInput): Paise {
  return toPaise(MathBN.convert(rupees).toNumber())
}
