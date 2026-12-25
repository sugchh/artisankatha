import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { Refusal } from "../../../lib/errors"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import {
  holdDeadline,
  type ReacquireResult,
  type SettlePlan,
} from "../../../modules/checkout/attempt"
import { claimStock, holdLinesColumn, underInventoryLocks } from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"
import { freshPromise } from "./check-serviceability"

// A payment that came after its deadline takes its pieces again (ADR 0137): the start's own check,
// under the same inventory keys, against stock that is really free, never another shopper's hold
// or order. Taken, the attempt gets fresh hold lines and a fresh ten minutes, is active again and
// marked late, and the cart gets a fresh promise. Not taken is an outcome, not an error, so settle
// can send the payment to its refund. The keys are let go before the order is made, since Medusa's
// own reservation takes the same ones (ADR 0137).
export const reacquireHoldStep = createStep(
  "reacquire-hold",
  async ({ plan }: Readonly<{ plan: SettlePlan }>, { container }) => {
    if (plan.outcome !== "complete") {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Only a paid attempt is re-held")
    }
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const { attempt_id, cart } = plan
    const at = now()
    const promise = await freshPromise(container, cart.id)
    try {
      await underInventoryLocks(container, cart.needs, async () => {
        const holdLines = await claimStock(container, {
          cart_id: cart.id,
          needs: cart.needs,
          now: at,
        })
        await checkout.updatePaymentAttempts({
          id: attempt_id,
          status: "active",
          // Whether the hold had run out unpaid, for a payment that goes back after all (ADR 0195).
          end_reason: plan.lapsed ? "lapsed" : null,
          late: true,
          expires_at: holdDeadline(at),
          hold_lines: holdLinesColumn(holdLines),
        })
      })
    } catch (error) {
      const taken =
        error instanceof Refusal &&
        (error.code === "temporarily_reserved" || error.code === "insufficient_inventory")
      if (taken) return new StepResponse<ReacquireResult>({ ok: false, reason: error.code })
      throw error
    }
    return new StepResponse<ReacquireResult>({ ok: true, promise })
  }
)
