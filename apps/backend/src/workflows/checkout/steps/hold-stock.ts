import type { PaymentProvider } from "@artisankatha/shared"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CHECKOUT_MODULE } from "../../../modules/checkout"
import { holdDeadline, type PaymentAttemptRow } from "../../../modules/checkout/attempt"
import { now } from "../../../modules/checkout/clock"
import {
  claimStock,
  holdLinesColumn,
  underInventoryLocks,
  type StockNeed,
} from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type HoldStockInput = Readonly<{
  cart_id: string
  provider: PaymentProvider
  content_hash: string
  amount_paise: number
  needs: readonly StockNeed[]
}>

// The hold itself (ADR 0137): under the inventory keys, every need is checked against the stock,
// Medusa's reservations and other shoppers' live holds, and the attempt is written with its hold
// lines and a deadline ten minutes from now, inside the same keys, so two shoppers pressing Pay
// for the last piece at once see one winner. Undoing it deletes the attempt, so a start that fails
// later, at the payment session or at Razorpay, leaves no hold behind.
export const holdStockStep = createStep(
  "hold-stock",
  async (input: HoldStockInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const attempt = await underInventoryLocks(container, input.needs, async () => {
      const at = now()
      const holdLines = await claimStock(container, {
        cart_id: input.cart_id,
        needs: input.needs,
        now: at,
      })
      return checkout.createPaymentAttempts({
        cart_id: input.cart_id,
        provider: input.provider,
        status: "active",
        content_hash: input.content_hash,
        amount_paise: input.amount_paise,
        expires_at: holdDeadline(at),
        hold_lines: holdLinesColumn(holdLines),
      })
    })
    return new StepResponse<PaymentAttemptRow, string>(attempt, attempt.id)
  },
  async (attemptId, { container }) => {
    if (!attemptId) return
    await container.resolve<CheckoutModuleService>(CHECKOUT_MODULE).deletePaymentAttempts(attemptId)
  }
)
