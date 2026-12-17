import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import type { PaymentAttemptRow } from "../../../modules/checkout/attempt"
import type { StartContext } from "./read-start-context"

export type StartAnswer = Readonly<{
  attempt: PaymentAttemptRow
  /** The cart is already an order: the attempt its order names, which settle converts if the webhook made it. */
  ordered: boolean
}>

/** The start's answer: the attempt it held for, or the one it answered as it stands. A read. */
export const answerStartStep = createStep(
  "answer-start",
  async ({
    context,
    recorded,
  }: Readonly<{ context: StartContext; recorded?: PaymentAttemptRow }>) => {
    if (context.kind === "reuse") {
      return new StepResponse<StartAnswer>({ attempt: context.attempt, ordered: context.ordered })
    }
    if (!recorded) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The start held for no attempt")
    }
    return new StepResponse<StartAnswer>({ attempt: recorded, ordered: false })
  }
)
