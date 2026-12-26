import type { PaymentProvider } from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { Refusal } from "../../../lib/errors"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import {
  holdAllowanceWait,
  isLiveHold,
  openPayment,
  readAllowanceAttempts,
  secondsUntil,
} from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type AssertHoldAllowanceInput = Readonly<{
  cart_id: string
  customer_id: string
  provider: PaymentProvider
}>

// The hold allowance (ADR 0137), counted by the account that holds the bag, which signing in
// proves: never by the cart's email or the phone typed on its address, which a shopper sets to
// anyone's. One live hold for each account across its carts, and at most three unpaid holds an
// hour, this cart's and those of every cart of the account counted together. Both are read in
// memory from the handful of attempts of the last hour and their carts. A start past either is
// refused with rate_limited and the seconds until it can go through, and with why, since the checkout has
// words for the hour's three (ADR 0195) and for another cart's payment (ADR 0204). The same cart starting
// again while its hold is live is no second hold. The hour's three are asked for a payment online alone: a
// shopper whose payments fail can order in cash at once, which has a limit of its own (ADR 0195). A read
// and a rule: nothing to undo.
export const assertHoldAllowanceStep = createStep(
  "assert-hold-allowance",
  async ({ cart_id, customer_id, provider }: AssertHoldAllowanceInput, { container }) => {
    const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const at = now()
    const recent = await readAllowanceAttempts(checkout, at)
    const otherCarts = [
      ...new Set(
        recent.flatMap((attempt) => (attempt.cart_id === cart_id ? [] : [attempt.cart_id]))
      ),
    ]
    const { data: carts } = otherCarts.length
      ? await query.graph({
          entity: "cart",
          fields: ["id", "customer_id"],
          filters: { id: otherCarts },
        })
      : { data: [] }
    const accountsCarts = new Set([
      cart_id,
      ...carts.flatMap((cart) => (cart.customer_id === customer_id ? [cart.id] : [])),
    ])
    const accounts = recent.filter((attempt) => accountsCarts.has(attempt.cart_id))

    // Another cart's live hold lapses at its deadline: then a second start can go through.
    const clashes = accounts.filter(
      (attempt) => attempt.cart_id !== cart_id && isLiveHold(attempt, at)
    )
    const payment = openPayment(clashes, at)
    const clashing = payment ?? clashes[0]
    if (clashing) {
      throw new Refusal("rate_limited", {
        retry_after: secondsUntil(new Date(clashing.expires_at), at),
        ...(payment && { reason: "payment_open" }),
      })
    }
    const wait = provider === "cod" ? 0 : holdAllowanceWait(accounts, at)
    if (wait > 0) {
      throw new Refusal("rate_limited", { retry_after: wait, reason: "holds_an_hour" })
    }
    return new StepResponse(undefined)
  }
)
