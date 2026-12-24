import { Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { ATTEMPT_LOCK_TIMEOUT_S, makingLockKey } from "../../../modules/checkout/attempt"

export type WaitForTheMakingInput = Readonly<{ cart_id: string }>

// Waits until no run is making the bag's order, or undoing it (ADR 0167). Settle's own locks go after two
// minutes, whether their run is over or not, and until it is, the order that this one would find can still
// be undone. One that goes on for longer than a lock is waited for throws, as for any lock that is held.
export const waitForTheMakingStep = createStep(
  "wait-for-the-making",
  async ({ cart_id }: WaitForTheMakingInput, { container }) => {
    await container
      .resolve(Modules.LOCKING)
      .execute(makingLockKey(cart_id), async () => {}, { timeout: ATTEMPT_LOCK_TIMEOUT_S })
    return new StepResponse(undefined)
  }
)
