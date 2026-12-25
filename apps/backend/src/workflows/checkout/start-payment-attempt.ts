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
  updateTaxLinesWorkflow,
} from "@medusajs/medusa/core-flows"

import { payLockKeys } from "../../lib/pay-limits"
import { answerStartStep } from "./steps/answer-start"
import { assertHoldAllowanceStep } from "./steps/assert-hold-allowance"
import { assertPayLimitsStep } from "./steps/assert-pay-limits"
import { bringBagToDateStep } from "./steps/bring-bag-to-date"
import { checkServiceabilityStep } from "./steps/check-serviceability"
import { holdStockStep } from "./steps/hold-stock"
import { paymentSessionInputStep } from "./steps/payment-session-input"
import { readStartContextStep } from "./steps/read-start-context"
import { readTaxedCartStep } from "./steps/read-taxed-cart"
import { recordPaymentSessionStep } from "./steps/record-payment-session"
import { supersedeAttemptsStep } from "./steps/supersede-attempts"

// The start of a payment (ADR 0137), under Medusa's cart lock, whose key is the cart's id, so no
// change to the bag lands in the middle. The bag is brought to today's prices and promotions first, so
// the total that is compared is what the order would come to, and one with a piece that the shop
// doesn't sell any more is refused there (ADR 0194). The cart's live attempt for the same contents is
// answered as it is, its deadline never moving. Otherwise the cart's earlier attempts end, the
// account's limits, the hold allowance and the courier are asked, the bag's GST is worked out afresh and
// the bag read again, the pieces are held under the inventory keys, the attempt's id and the frozen
// delivery promise go into the cart's metadata (which Medusa's completion copies onto the order), and
// the payment session is made: Razorpay's order for paying online, the store's cash provider for cash.
// The limits, the allowance and the hold run under the lock of the account's mailbox (ADR 0210), so two
// carts of one shopper starting at once wait in turn, and a cash order under its mobile number's too (ADR
// 0195).
// Each write is undone when a later step fails, so a start that fails leaves no hold behind. Medusa's
// own cart workflows run as steps here, and skip their own lock under the one this holds.
//
// The GST is worked out again since Medusa leaves it wrong on a bag in two ways: the same piece added
// again can get SGST twice, and one whose price crossed a rate's limit keeps the old rate when only
// its number changes (ADR 0190). It comes after every refusal that needs no tax, so a piece that
// takes no cash is refused as that, though its GST class is missing too, and before the hold, whose
// amount and contents are the bag's as read after it.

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

    bringBagToDateStep(input)
    const context = readStartContextStep(input)

    // A cart that has answered an attempt before has its collection already.
    when(
      "payment-collection",
      { context },
      ({ context }) => context.kind === "new" && context.payment_collection_id === null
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
        const accountKey = transform({ input, fresh }, payLockKeys)
        supersedeAttemptsStep(transform({ fresh }, ({ fresh }) => ({ attempts: fresh.supersede })))
        acquireLockStep({ key: accountKey, timeout: LOCK_TIMEOUT_S, ttl: LOCK_TTL_S }).config({
          name: "acquire-account-lock",
        })
        assertPayLimitsStep(
          transform({ input, fresh }, ({ input: { cart_id, provider }, fresh }) => {
            const { customer_id, pieces, phone } = fresh
            return { cart_id, provider, customer_id, pieces, phone }
          })
        )
        assertHoldAllowanceStep(
          transform({ input, fresh }, ({ input, fresh }) => ({
            cart_id: input.cart_id,
            customer_id: fresh.customer_id,
            provider: input.provider,
          }))
        )
        const service = checkServiceabilityStep(
          transform({ input }, ({ input }) => ({
            cart_id: input.cart_id,
            provider: input.provider,
          }))
        )
        // Medusa's total is the pieces' prices whatever their tax, but it reckons it through the tax.
        // So the collection follows it, to the last decimal that the order's check compares.
        updateTaxLinesWorkflow.runAsStep({
          input: { cart_id: input.cart_id, force_refresh_payment_collection: true },
        })
        const taxed = readTaxedCartStep(input)
        const attempt = holdStockStep(
          transform({ input, taxed }, ({ input, taxed }) => ({
            cart_id: input.cart_id,
            provider: input.provider,
            content_hash: taxed.content_hash,
            amount_paise: taxed.cart.amount_paise,
            needs: taxed.cart.needs,
          }))
        )
        releaseLockStep({ key: accountKey }).config({ name: "release-account-lock" })
        updateCartsStep(
          transform({ input, attempt, service }, ({ input, attempt, service }) => {
            const metadata: CartMeta = { v: 1, attempt_id: attempt.id, promise: service.promise }
            return [{ id: input.cart_id, metadata }]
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
