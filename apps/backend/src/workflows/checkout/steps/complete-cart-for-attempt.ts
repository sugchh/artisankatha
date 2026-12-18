import { isErrorCode, type ErrorCode } from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

import { CHECKOUT_MODULE } from "../../../modules/checkout"
import type { CompletionResult, SettlePlan } from "../../../modules/checkout/attempt"
import type CheckoutModuleService from "../../../modules/checkout/service"

/** The refusals that mean the pieces can't be had for this payment, which then waits for its refund. */
const UNHONOURED_CODES: readonly ErrorCode[] = [
  "insufficient_inventory",
  "temporarily_reserved",
  "attempt_superseded",
  "attempt_expired",
]

// A paid attempt marked settling, then Medusa's own completion of its cart as a step of settle
// (ADR 0137): completeCartWorkflow run as a workflow inside this step, as its runAsStep runs one.
// The step's key marks it a sub-workflow, so its cart lock steps skip themselves under the lock
// settle already holds, and its transaction hangs off settle's. Unlike runAsStep, a completion that
// fails is answered, not thrown: a refusal about the pieces means this payment can't be honoured,
// and anything else is a failure settle records. Medusa's own steps have already undone what the
// failed completion did, and the settling mark stays: once money has moved, nothing is rolled back.
export const completeCartForAttemptStep = createStep(
  "complete-cart-for-attempt",
  async ({ plan }: Readonly<{ plan: SettlePlan }>, context) => {
    if (plan.outcome !== "complete") {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Only a paid attempt is completed")
    }
    const { container } = context
    await container.resolve<CheckoutModuleService>(CHECKOUT_MODULE).updatePaymentAttempts({
      id: plan.attempt_id,
      status: "settling",
      razorpay_payment_id: plan.payment_id,
    })
    const { result, errors } = await completeCartWorkflow(container).run({
      input: { id: plan.cart.id },
      throwOnError: false,
      context: {
        parentStepIdempotencyKey: context.idempotencyKey,
        transactionId: `${context.transactionId}-complete-cart`,
      },
    })
    const failure = errors?.[0]?.error as
      Readonly<{ code?: unknown; message?: unknown }> | undefined
    if (!failure) return new StepResponse<CompletionResult>({ ok: true, order_id: result.id })
    const code = isErrorCode(failure.code) ? failure.code : null
    if (code && UNHONOURED_CODES.includes(code)) {
      return new StepResponse<CompletionResult>({ ok: false, unhonoured: true, code })
    }
    const message = typeof failure.message === "string" ? failure.message : "The order wasn't made"
    // A completion that failed for a reason no refusal names is the operator's to look at: the
    // line names the attempt, whose `last_error` holds Medusa's words, which a log line never
    // carries, since they can quote a stored value (ADR 0138).
    if (!code) {
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        .error(`settle_failed attempt_id=${plan.attempt_id}`)
    }
    return new StepResponse<CompletionResult>({ ok: false, unhonoured: false, message, code })
  }
)
