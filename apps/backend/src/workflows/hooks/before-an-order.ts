import { CASH_ON_DELIVERY, cashAllowed, toPaise } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

/** What this hook reads of a cart. */
type Cart = {
  total: BigNumberInput
  payment_collection?: { payment_sessions?: { amount: BigNumberInput; provider_id: string }[] }
}

// Medusa runs this before it makes an order. When a start of a payment fails, Medusa makes the
// session before it again, with the old amount. It doesn't compare that with the cart's total.
completeCartWorkflow.hooks.validate(({ cart }: { cart: Cart }) => {
  const sessions = cart.payment_collection?.payment_sessions ?? []
  if (!sessions.every(({ amount }) => MathBN.eq(amount, cart.total))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This payment is for another total.")
  }
  const isCash = sessions.some(({ provider_id }) => provider_id === CASH_ON_DELIVERY)
  // Medusa keeps the total in rupees, and the rule counts paise, as the checkout page does.
  if (isCash && !cashAllowed(toPaise(MathBN.convert(cart.total).toFixed()))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order is too large for cash.")
  }
})
