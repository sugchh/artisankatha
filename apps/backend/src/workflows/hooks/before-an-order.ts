import type { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

import { CASH_ON_DELIVERY } from "../../scripts/setup-store"

/** What this hook reads of a cart. */
type Cart = {
  total: BigNumberInput
  payment_collection?: { payment_sessions?: { amount: BigNumberInput; provider_id: string }[] }
}

/** The most that an order may come to when it is paid in cash. Medusa keeps amounts in rupees. */
const CASH_LIMIT_RUPEES = 5_000

// Medusa runs this before it makes an order. When a start of a payment fails, Medusa makes the
// session before it again, with the old amount. It doesn't compare that with the cart's total.
completeCartWorkflow.hooks.validate(({ cart }: { cart: Cart }) => {
  const sessions = cart.payment_collection?.payment_sessions ?? []
  if (!sessions.every(({ amount }) => MathBN.eq(amount, cart.total))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This payment is for another total.")
  }
  const isCash = sessions.some(({ provider_id }) => provider_id === CASH_ON_DELIVERY)
  if (isCash && MathBN.gt(cart.total, CASH_LIMIT_RUPEES)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order is too large for cash.")
  }
})
