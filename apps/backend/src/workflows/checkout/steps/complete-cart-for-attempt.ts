import { isErrorCode, type ErrorCode } from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

import { askingFirst } from "../../../lib/asking-first"
import { now } from "../../../lib/clock"
import {
  PROMOTION_GONE,
  holdingPromotions,
  unlinkDeletedPromotions,
} from "../../../lib/held-promotions"
import { reportFailure } from "../../../lib/report"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import {
  ATTEMPT_LOCK_TIMEOUT_S,
  ATTEMPT_LOCK_TTL_S,
  ORDER_NOT_MADE,
  firstDeadlineOf,
  makingLockKey,
  type CompletionResult,
  type SettlePlan,
} from "../../../modules/checkout/attempt"
import { captureGatewayPayment, readPaidAt, readReturn } from "../../../modules/checkout/gateway"
import type CheckoutModuleService from "../../../modules/checkout/service"
import { RazorpayError } from "../../../modules/razorpay/client"
import { bringBagToDate } from "../bring-bag-to-date"

/**
 * The refusals that mean the pieces can't be had for this payment, which then waits for its refund.
 * `attempt_expired` isn't one (ADR 0190): the payment came in time and the deadline passed since, so
 * the next settle takes the pieces again as for a late one, and refunds it only if they are gone.
 */
const UNHONOURED_CODES: readonly ErrorCode[] = [
  "insufficient_inventory",
  "temporarily_reserved",
  "attempt_superseded",
]

// A paid attempt marked settling, then Medusa's own completion of its cart as a step of settle
// (ADR 0137): completeCartWorkflow run as a workflow inside this step, as its runAsStep runs one.
// The step's key marks it a sub-workflow, so its cart lock steps skip themselves under the lock
// settle already holds, and its transaction hangs off settle's. Unlike runAsStep, a completion that
// fails is answered, not thrown: a refusal about the pieces means this payment can't be honoured,
// and anything else is a failure settle records. Medusa's own steps have already undone what the
// failed completion did, and the settling mark stays: once money has moved, nothing is rolled back.
//
// A payment that Razorpay only authorized is captured first (ADR 0190): the store's checks have
// passed, and no order is made while its money isn't the store's. One that can't be captured is
// recorded and tried again. A completion that fails after Medusa took the payment has Medusa ask
// Razorpay to refund it, so the answer says whether that refund stands. The attempt's hold is kept
// for as long as this can take, so a deadline that passes meanwhile doesn't refuse its own order. When no
// order comes of it, settle writes the deadline that the attempt then has (ADR 0210).
//
// It runs under a lock of its own, which is renewed until the order is made or undone (ADR 0167), since
// settle's two go after two minutes and no other settle may take over an order that can still be undone. A
// completion that takes longer than any run may is given up, and settle fails with it as if the backend had
// died: the completion neither goes on nor undoes anything, and the next settle finishes the order.
//
// A promotion that went while the shopper's hold ran is kept for them when they paid in time, by the
// deadline that the attempt was made with, which a try after a crash reads the same (ADR 0194).
// Otherwise its order isn't made: a payment goes back, and a cash press, which nothing was held for,
// is refused with the new total, the bag brought to today's prices as by the start.
export const completeCartForAttemptStep = createStep(
  "complete-cart-for-attempt",
  async ({ plan }: Readonly<{ plan: SettlePlan }>, context) => {
    if (plan.outcome !== "complete") {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Only a paid attempt is completed")
    }
    const { container } = context
    const { attempt_id, payment_id } = plan
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const attempt = await checkout.retrievePaymentAttempt(attempt_id)
    const heldUntil = new Date(now().getTime() + ATTEMPT_LOCK_TTL_S * 1000)
    await checkout.updatePaymentAttempts({
      id: attempt_id,
      status: "settling",
      razorpay_payment_id: payment_id,
      ...(new Date(attempt.expires_at) < heldUntil && { expires_at: heldUntil }),
    })
    if (payment_id && plan.authorized) {
      try {
        await captureGatewayPayment(attempt, payment_id)
      } catch (error) {
        // Razorpay's own words go to Sentry alone.
        const why = error instanceof RazorpayError ? error.kind : undefined
        reportFailure(logger, "settle_failed", { attempt_id }, error, why)
        return new StepResponse<CompletionResult>(failed(error, null))
      }
    }
    const cart_id = plan.cart.id
    await unlinkDeletedPromotions(container, cart_id)
    const scope = holdingPromotions(askingFirst(container), {
      attempt_id,
      keptUntil: async () => {
        const deadline = firstDeadlineOf(attempt)
        return payment_id && (await readPaidAt(payment_id)) <= deadline ? deadline : null
      },
    })
    const complete = () =>
      completeCartWorkflow(scope).run({
        input: { id: cart_id },
        throwOnError: false,
        context: {
          parentStepIdempotencyKey: context.idempotencyKey,
          transactionId: `${context.transactionId}-complete-cart`,
        },
      })
    const { result, errors } = await container
      .resolve(Modules.LOCKING)
      .execute(makingLockKey(cart_id), complete, {
        timeout: ATTEMPT_LOCK_TIMEOUT_S,
        expire: ATTEMPT_LOCK_TTL_S,
      })
    const failure = errors?.[0]?.error as
      Readonly<{ code?: unknown; message?: unknown }> | undefined
    if (!failure) return new StepResponse<CompletionResult>({ ok: true, order_id: result.id })
    if (failure.code === PROMOTION_GONE) {
      if (payment_id) {
        return new StepResponse<CompletionResult>({
          ok: false,
          unhonoured: true,
          code: ORDER_NOT_MADE,
        })
      }
      const { idempotencyKey, transactionId } = context
      await bringBagToDate(
        { container, idempotencyKey, transactionId: String(transactionId) },
        cart_id
      )
      return new StepResponse<CompletionResult>({
        ok: false,
        unhonoured: true,
        code: "total_changed",
      })
    }
    const code = isErrorCode(failure.code) ? failure.code : null
    if (code && UNHONOURED_CODES.includes(code)) {
      return new StepResponse<CompletionResult>({ ok: false, unhonoured: true, code })
    }
    // A completion that failed for a reason no refusal names is the operator's to look at.
    if (!code) reportFailure(logger, "settle_failed", { attempt_id }, failure)
    const refund = payment_id ? await readReturn(attempt, payment_id) : null
    return new StepResponse<CompletionResult>({
      ...failed(failure, code),
      ...(refund && refund !== "unavailable" && { given_back: refund }),
    })
  }
)

/** A completion that made no order, for a reason that isn't the pieces'. */
function failed(error: unknown, code: ErrorCode | null) {
  const { message } = error as Readonly<{ message?: unknown }>
  return {
    ok: false as const,
    unhonoured: false as const,
    message: typeof message === "string" ? message : "The order wasn't made",
    code,
  }
}
