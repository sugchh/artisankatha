import type { CartMeta } from "@artisankatha/shared"
import {
  WorkflowResponse,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  emitEventStep,
  releaseLockStep,
  updateCartsStep,
} from "@medusajs/medusa/core-flows"

import { now } from "../../lib/clock"
import {
  ATTEMPT_LOCK_TIMEOUT_S,
  ATTEMPT_LOCK_TTL_S,
  CHECKOUT_EVENTS,
  attemptLockKey,
  settleOutcome,
} from "../../modules/checkout/attempt"
import { refundPaymentAttemptWorkflow } from "./refund-payment-attempt"
import { readAttemptStep, writeAttemptStep } from "./steps/attempt-rows"
import { completeCartForAttemptStep } from "./steps/complete-cart-for-attempt"
import { decideSettleStep } from "./steps/decide-settle"
import { finishMakingOrderStep } from "./steps/finish-making-order"
import { reacquireHoldStep } from "./steps/reacquire-hold"
import { reopenOrderlessStep } from "./steps/reopen-orderless"
import { takeOrderPaymentStep } from "./steps/take-order-payment"
import { waitForTheMakingStep } from "./steps/wait-for-the-making"

// Settle (ADR 0137): where a paid attempt becomes an order, whoever asks. The confirm route asks
// after Razorpay's window, the start when Razorpay's webhook made the order first, a cash order in
// the same request as its start, Razorpay's word that the order was paid (ADR 0190), and the job that
// finishes late payments every few minutes (ADR 0138); every call ends in one of the same results,
// under the attempt's lock and Medusa's cart lock. The plan decides what happens: a paid attempt
// whose deadline passed takes its pieces again first, with a fresh promise for the cart, and a paid
// attempt is completed by Medusa's own workflow, as a step, which copies the attempt's id and promise
// from the cart onto the order. An order that exists by then, whoever made it, has its money taken
// and recorded. What the attempt becomes is then worked out once, by `settleOutcome`, and written
// once, and a payment online the store can't honour is refunded there and then. One that went back
// already is told to the shopper. The answer is the attempt, the refusal a cash order answers with
// when it made no order, and whether nothing could be decided yet. Nothing after money has moved is
// undone.

export type SettlePaymentAttemptInput = Readonly<{
  attempt_id: string
  /**
   * Whether a cash attempt still holding is placed now: true for the shopper's own requests, false
   * for the job, which only finds an order that already exists.
   */
  place_cod_order: boolean
  /** Whether an attempt that is closed is looked at too, for money that came to it (ADR 0190). */
  closed_too?: boolean
}>

export const settlePaymentAttemptWorkflow = createWorkflow(
  "settle-payment-attempt",
  function (input: SettlePaymentAttemptInput) {
    const located = readAttemptStep(input)
    const attemptKey = transform({ located }, ({ located }) => attemptLockKey(located.id))
    const cartKey = transform({ located }, ({ located }) => located.cart_id)
    // The attempt's lock, then the cart's, each a step of its own: the attempt's stays held while a
    // completion or a bag change has the cart, so a second settle of the attempt waits behind this
    // one, and it goes when its step is undone if the cart never frees.
    acquireLockStep({
      key: attemptKey,
      timeout: ATTEMPT_LOCK_TIMEOUT_S,
      ttl: ATTEMPT_LOCK_TTL_S,
    }).config({
      name: "acquire-attempt-lock",
    })
    acquireLockStep({
      key: cartKey,
      timeout: ATTEMPT_LOCK_TIMEOUT_S,
      ttl: ATTEMPT_LOCK_TTL_S,
    }).config({
      name: "acquire-cart-lock",
    })

    waitForTheMakingStep({ cart_id: cartKey })
    // An attempt whose order isn't there any more is open again (ADR 0167), and an order that a dead
    // backend left half made is finished before settle looks for it (ADR 0193).
    reopenOrderlessStep({ attempt_id: input.attempt_id })
    finishMakingOrderStep({ attempt_id: input.attempt_id })

    const plan = decideSettleStep(input)

    const reacquired = when(
      "reacquire-late-hold",
      { plan },
      ({ plan }) => plan.outcome === "complete" && plan.late
    ).then(() => reacquireHoldStep({ plan }))

    when("refresh-promise", { reacquired }, ({ reacquired }) => reacquired?.ok === true).then(
      () => {
        updateCartsStep(
          transform({ plan, reacquired }, ({ plan, reacquired }) => {
            const metadata: CartMeta = {
              v: 1,
              attempt_id: plan.attempt_id,
              promise: reacquired?.ok ? reacquired.promise : null,
            }
            return plan.outcome === "complete" ? [{ id: plan.cart.id, metadata }] : []
          })
        )
      }
    )

    const completion = when(
      "complete-cart",
      { plan, reacquired },
      ({ plan, reacquired }) =>
        plan.outcome === "complete" && (!plan.late || reacquired?.ok === true)
    ).then(() => completeCartForAttemptStep({ plan }))

    // Steps for an order that exists belong here: it is the attempt's, and nothing is written of the
    // attempt before they ran.
    const orderId = transform({ plan, completion }, ({ plan, completion }) => {
      if (plan.outcome === "order_exists") return plan.order_id
      return completion?.ok ? completion.order_id : null
    })
    const taken = when(
      "take-order-payment",
      { plan, orderId },
      ({ plan, orderId }) => plan.provider === "razorpay" && orderId !== null
    ).then(() =>
      takeOrderPaymentStep(
        transform({ plan, orderId }, ({ plan, orderId }) => ({
          attempt_id: plan.attempt_id,
          order_id: String(orderId),
        }))
      )
    )

    const outcome = transform(
      { plan, reacquired, completion, taken },
      ({ plan, reacquired, completion, taken }) =>
        settleOutcome(plan, reacquired, completion, now(), taken)
    )
    writeAttemptStep(transform({ outcome }, ({ outcome }) => ({ columns: outcome.columns })))

    // The refund that another hand made: the shopper's email follows it as it follows the store's own.
    when("tell-given-back", { outcome }, ({ outcome }) => Boolean(outcome.columns?.refund_id)).then(
      () => {
        emitEventStep({
          eventName: CHECKOUT_EVENTS.refunded_unavailable,
          data: { id: input.attempt_id },
        })
      }
    )

    // The refund runs as a step under the attempt's lock settle holds, so its own lock steps skip
    // themselves.
    when("refund-unhonoured", { outcome }, ({ outcome }) => outcome.refund).then(() => {
      refundPaymentAttemptWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({
          attempt_id: plan.attempt_id,
          from: "refund_pending" as const,
        })),
      })
    })

    const attempt = readAttemptStep(input).config({ name: "read-settled-attempt" })
    releaseLockStep({
      key: transform({ attemptKey, cartKey }, ({ attemptKey, cartKey }) => [attemptKey, cartKey]),
    })

    return new WorkflowResponse(
      transform({ attempt, outcome, plan }, ({ attempt, outcome, plan }) => ({
        attempt,
        refusal: outcome.refusal,
        /** Nothing was decided, since Razorpay couldn't be asked or a cash order is being placed. */
        unread: plan.outcome === "unread" || plan.outcome === "placing",
        /** It is the cash order: whether there is one is known within minutes (ADR 0205). */
        placing: plan.outcome === "placing",
      }))
    )
  }
)
