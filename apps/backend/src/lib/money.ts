import { toPaise, type Paise } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"

/** An amount as Medusa keeps it, in rupees, in the paise that the store counts. */
export function paiseOf(rupees: BigNumberInput): Paise {
  return toPaise(MathBN.convert(rupees).toFixed())
}
