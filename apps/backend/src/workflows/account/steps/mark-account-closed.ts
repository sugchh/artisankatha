import { Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { readClosing, refuseWhileUnsettled } from "../../../lib/closing"
import { markClosed } from "../../../lib/closed-accounts"
import { mailboxKey } from "../../../lib/mailbox"
import { mailboxLock } from "../../../lib/pay-limits"
import type { CloseAccountInput } from "../close-account"

/** Long enough to wait out a press of Pay, which holds the lock while it asks the courier. */
const WAIT_S = 15

/**
 * Refuses an account with a payment that isn't over, or writes down that it is closed (ADR 0215). Both under
 * the lock of its mailbox, which a press of Pay is counted under: so a press either has its attempt by then,
 * and the account stays, or it finds the account closed and starts nothing. It isn't undone.
 */
export const markAccountClosedStep = createStep(
  "mark-account-closed",
  async ({ customer_id }: CloseAccountInput, { container }) => {
    const closing = await readClosing(container, customer_id)
    if (!closing?.email || closing.accounts.length === 0) return new StepResponse(undefined)
    const { accounts, email } = closing
    await container.resolve(Modules.LOCKING).execute(
      mailboxLock(mailboxKey(email)),
      async () => {
        await refuseWhileUnsettled(container, closing)
        await markClosed(container, accounts, email)
      },
      { timeout: WAIT_S }
    )
    return new StepResponse(undefined)
  }
)
