import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { config } from "../config/env"
import { CHECKOUT_MODULE } from "../modules/checkout"
import { holdLinesOf } from "../modules/checkout/holds"
import type CheckoutModuleService from "../modules/checkout/service"
import { emailKey } from "./email-keys"
import { composeEmail, sendTransactionalEmail, type TransactionalEmail } from "./send-email"
import type { Run } from "./tries"

// The email of a refunded payment that couldn't become an order (ADR 0138). It goes to the email of
// the account that holds the cart, which Register confirmed with a code (ADR 0130), and greets the
// account's first name. Never the cart's own email or address: Medusa lets a signed-in shopper set
// a cart's email to anyone's. It goes once for each attempt, under its key, so an event that comes
// twice, or the operator's rerun after a refused refund, sends it once. Its words follow the reason
// settle wrote on the attempt: a bag that changed while the shopper paid (`attempt_superseded`), or
// pieces that had gone by the time the payment came (any other). The amount is the attempt's, and
// the pieces are the ones it held.
//
// The follow-up job calls it too (ADR 0168), and its rule leaves out a cart with no account as this
// does (follow-ups.ts): a check that changes here changes there.

/** Sends the refund email for an attempt. An attempt, or an account, that has gone sends nothing. */
export async function notifyLateRefund(
  container: MedusaContainer,
  attemptId: string,
  run?: Run
): Promise<void> {
  if (config.phase !== "run") throw new Error("no storefront URL in the build phase")
  const { storefrontUrl } = config
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const resource = { type: "payment_attempt", id: attemptId }
  const names = () => ({ template: "payment-refunded-unavailable", resource })

  type LateRefundEmail = TransactionalEmail<"payment-refunded-unavailable">
  const email = await composeEmail(
    container,
    run,
    names,
    async (): Promise<LateRefundEmail | null> => {
      const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
      const [attempt] = await checkout.listPaymentAttempts({ id: attemptId })
      if (!attempt) {
        logger.warn(`refund email skipped: attempt not found attempt_id=${attemptId}`)
        return null
      }
      const account = await readAccount(container, attempt.cart_id)
      if (!account?.email) {
        logger.warn(`refund email skipped: no account on the cart attempt_id=${attemptId}`)
        return null
      }
      const pieces = holdLinesOf(attempt.hold_lines).reduce((sum, line) => sum + line.quantity, 0)
      return {
        template: "payment-refunded-unavailable",
        to: account.email,
        data: {
          first_name: account.first_name ?? "",
          amount_paise: attempt.amount_paise,
          // A piece whose stock Medusa doesn't count has no hold line, yet the payment was for it.
          pieces: Math.max(pieces, 1),
          reason: attempt.last_error === "attempt_superseded" ? "bag_changed" : "unavailable",
          bag_url: new URL("/bag", storefrontUrl).href,
        },
        idempotencyKey: emailKey("payment-refunded-unavailable", attemptId),
        resource,
      }
    }
  )
  if (email) await sendTransactionalEmail(container, email, run)
}

/** The account that holds a cart: a customer with an account, never a guest's record. */
async function readAccount(container: MedusaContainer, cartId: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: ["customer_id"],
    filters: { id: cartId },
  })
  const customerId = carts[0]?.customer_id
  if (!customerId) return undefined
  const { data: customers } = await query.graph({
    entity: "customer",
    fields: ["email", "first_name"],
    filters: { id: customerId, has_account: true },
  })
  return customers[0]
}
