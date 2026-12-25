import type { PaymentProvider } from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { Refusal } from "../../../lib/errors"
import { readAttemptCart, type AttemptCart } from "../../../modules/checkout/cart"
import { contentHashOfCart } from "../../../modules/checkout/content-hash"

export type ReadTaxedCartInput = Readonly<{
  cart_id: string
  provider: PaymentProvider
  /** The total the checkout page showed, in paise. */
  total_paise: number
}>

/** What a new attempt takes of its bag, as it stands once its tax was worked out. */
export type TaxedCart = Pick<AttemptCart, "amount_paise" | "needs"> &
  Readonly<{ content_hash: string }>

// The bag read again once its tax was worked out afresh (ADR 0190): what the attempt holds, its
// amount and its content hash all come from this read, and Razorpay is asked for that amount. Prices
// include GST, so its total stays what the page showed. One that moved all the same is refused, as
// before the tax. The answer is what the attempt takes and no more, so no email, name or address is in it.
// A read: nothing to undo.
export const readTaxedCartStep = createStep(
  "read-taxed-cart",
  async ({ cart_id, provider, total_paise }: ReadTaxedCartInput, { container }) => {
    const cart = await readAttemptCart(container.resolve(ContainerRegistrationKeys.QUERY), cart_id)
    const { amount_paise, needs } = cart
    if (amount_paise !== total_paise) throw new Refusal("total_changed")
    const content_hash = contentHashOfCart(cart, provider)
    return new StepResponse<TaxedCart>({ amount_paise, needs, content_hash })
  }
)
