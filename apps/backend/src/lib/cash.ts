import { codBagOffer } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"

import { Refusal } from "./errors"
import { paiseOf } from "./money"

/** What the cash rule reads of a cart. */
export type CashCart = { total: BigNumberInput; items: readonly unknown[] }

/**
 * Refuses a cash order of this cart with the shared rule's reason (ADR 0100). Every piece allows
 * cash until a piece's facts say otherwise (slice 27): none is made to order before then.
 */
export function refuseCash({ total, items }: CashCart): void {
  const pieces = items.map(() => ({ cod_eligible: true }))
  const verdict = codBagOffer({ pieces, amount_paise: paiseOf(total) })
  if (!verdict.eligible) throw new Refusal(verdict.reason)
}
