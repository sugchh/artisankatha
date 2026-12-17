import type { CartMeta, PaymentProvider } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"
import {
  WorkflowResponse,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
  releaseLockStep,
  updateCartsStep,
} from "@medusajs/medusa/core-flows"

import { answerStartStep } from "./steps/answer-start"
import { allowanceLockKey, assertHoldAllowanceStep } from "./steps/assert-hold-allowance"
import { checkServiceabilityStep } from "./steps/check-serviceability"
import { holdStockStep } from "./steps/hold-stock"
import { paymentSessionInputStep } from "./steps/payment-session-input"
import { readStartContextStep } from "./steps/read-start-context"
import { recordPaymentSessionStep } from "./steps/record-payment-session"
import { supersedeAttemptsStep } from "./steps/supersede-attempts"

// The start of a payment (ADR 0137), under Medusa's cart lock, whose key is the cart's id, so no
// change to the bag lands in the middle. The cart's live attempt for the same contents is answered
// as it is, its deadline never moving. Otherwise the cart's earlier attempts end, the hold
// allowance and the courier are asked, the pieces are held under the inventory keys, the attempt's
// id and the frozen delivery promise go into the cart's metadata (which Medusa's completion copies
// onto the order), and the payment session is made: Razorpay's order for paying online, the
// store's cash provider for cash. The allowance and the hold run under the account's own lock, so
// two carts of one account starting at once wait in turn. Each write is undone when a later step
// fails, so a start that fails leaves no hold behind. Medusa's own cart workflows run as steps
// here, and skip their own lock under the one this holds.

export type StartPaymentAttemptInput = Readonly<{
  cart_id: string
  provider: PaymentProvider
  /** The total the checkout page showed, in paise. */
  total_paise: number
}>

// Long enough to wait out a change to the bag, which holds the lock for at most 10 seconds, and to
// outlive the courier's answer and Razorpay's order.
const LOCK_TIMEOUT_S = 15
const LOCK_TTL_S = 60

export const startPaymentAttemptWorkflow = createWorkflow(
  "start-payment-attempt",
  function (input: StartPaymentAttemptInput) {
    acquireLockStep({ key: input.cart_id, timeout: LOCK_TIMEOUT_S, ttl: LOCK_TTL_S })

    const context = readStartContextStep(input)

    // A cart that has answered an attempt before has its collection already.
    when(
      "payment-collection",
      { context },
      ({ context }) => context.kind === "new" && context.cart.payment_collection_id === null
    ).then(() =>
      createPaymentCollectionForCartWorkflow.runAsStep({ input: { cart_id: input.cart_id } })
    )

    const recorded = when("new-attempt", { context }, ({ context }) => context.kind === "new").then(
      () => {
        const fresh = transform({ context }, ({ context }) => {
          if (context.kind !== "new") {
            throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "No new attempt to hold for")
          }
          return context
        })
        const accountKey = transform({ fresh }, ({ fresh }) =>
          allowanceLockKey(fresh.cart.customer_id)
        )
        supersedeAttemptsStep(transform({ fresh }, ({ fresh }) => ({ attempts: fresh.supersede })))
        acquireLockStep({ key: accountKey, timeout: LOCK_TIMEOUT_S, ttl: LOCK_TTL_S }).config({
          name: "acquire-account-lock",
        })
        assertHoldAllowanceStep(
          transform({ fresh }, ({ fresh }) => ({
            cart_id: fresh.cart.id,
            customer_id: fresh.cart.customer_id,
          }))
        )
        const service = checkServiceabilityStep(
          transform({ fresh }, ({ fresh }) => ({
            cart_id: fresh.cart.id,
            provider: fresh.provider,
          }))
        )
        const attempt = holdStockStep(
          transform({ fresh }, ({ fresh }) => ({
            cart_id: fresh.cart.id,
            provider: fresh.provider,
            content_hash: fresh.content_hash,
            amount_paise: fresh.cart.amount_paise,
            needs: fresh.cart.needs,
          }))
        )
        releaseLockStep({ key: accountKey }).config({ name: "release-account-lock" })
        updateCartsStep(
          transform({ fresh, attempt, service }, ({ fresh, attempt, service }) => {
            const metadata: CartMeta = { v: 1, attempt_id: attempt.id, promise: service.promise }
            return [{ id: fresh.cart.id, metadata }]
          })
        )
        const session = createPaymentSessionsWorkflow.runAsStep({
          input: paymentSessionInputStep({ attempt }),
        })
        return recordPaymentSessionStep(
          transform({ attempt, session }, ({ attempt, session }) => ({
            attempt_id: attempt.id,
            session: { id: session.id, data: session.data },
          }))
        )
      }
    )

    releaseLockStep({ key: input.cart_id })

    return new WorkflowResponse(answerStartStep({ context, recorded }))
  }
)
