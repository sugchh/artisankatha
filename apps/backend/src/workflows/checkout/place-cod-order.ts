import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"

import { Refusal } from "../../lib/errors"
import { abandonCodAttempt, type PaymentAttemptRow } from "../../modules/checkout/attempt"
import { settlePaymentAttemptWorkflow } from "./settle-payment-attempt"
import { startPaymentAttemptWorkflow } from "./start-payment-attempt"

// A cash-on-delivery order in one request (ADR 0100, ADR 0137): the start, the same hold a payment
// online takes, with the cash rules, then settle, which completes the cart with the cash session
// authorised and converts the attempt. Razorpay is never asked here: the route has looked for a payment
// online of the same bag by then (ADR 0196). The answer is the converted attempt. A failure after the
// start and before the order exists gives the attempt up, so its hold stops counting at once, and
// answers the refusal. The security check runs before it, on the route (ADR 0135).

export type PlaceCodOrderInput = Readonly<{
  cart_id: string
  /** The total the checkout page showed, in paise. */
  total_paise: number
}>

// The first half: the start, run as a workflow of its own rather than as a step, whose lock steps
// would skip themselves inside this one. A start that fails has undone itself and holds nothing.
// Undone when the second half throws before settle decided, as a lock that never freed: the
// attempt is given up as settle would.
const startCodAttemptStep = createStep(
  "start-cod-attempt",
  async ({ cart_id, total_paise }: PlaceCodOrderInput, { container }) => {
    const { result } = await startPaymentAttemptWorkflow(container).run({
      input: { cart_id, provider: "cod", total_paise },
    })
    return new StepResponse<PaymentAttemptRow, string>(result.attempt, result.attempt.id)
  },
  async (attemptId, { container }) => {
    if (attemptId) await abandonCodAttempt(container, attemptId, "The cash order wasn't placed")
  }
)

// The second half: settle, run as a workflow of its own with its two locks. A cash order answers
// with its order alone: settle gives up a cash attempt whose completion failed, and its refusal is
// the answer, or a failure to place the order when no refusal names it. Settle records every
// outcome itself, so there is nothing to undo.
const settleCodAttemptStep = createStep(
  "settle-cod-attempt",
  async ({ attempt_id }: Readonly<{ attempt_id: string }>, { container }) => {
    const { result } = await settlePaymentAttemptWorkflow(container).run({
      input: { attempt_id, place_cod_order: true },
    })
    if (result.attempt.status !== "converted") {
      throw result.refusal
        ? new Refusal(result.refusal)
        : new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The order could not be placed")
    }
    return new StepResponse<PaymentAttemptRow>(result.attempt)
  }
)

export const placeCodOrderWorkflow = createWorkflow(
  "place-cod-order",
  function (input: PlaceCodOrderInput) {
    const attempt = startCodAttemptStep(input)
    const settle = transform({ attempt }, ({ attempt }) => ({ attempt_id: attempt.id }))
    return new WorkflowResponse(settleCodAttemptStep(settle))
  }
)
