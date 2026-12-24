import { createHash } from "node:crypto"

import type { PaymentProvider } from "@artisankatha/shared"

// The content hash of a payment attempt (ADR 0137): what a payment is for, as one value. The start
// stores it, and the check before an order recomputes it from the cart, so a payment never completes
// a bag that changed under it: a piece added or removed, a quantity, the amount, the delivery PIN or
// state (the courier and the tax), or the way to pay. For a cash order it holds the mobile number too:
// the start counted the order for it (ADR 0174), so another number is another order. The lines are
// sorted, so the hash doesn't depend on the order the cart lists them.

export type ContentHashInput = Readonly<{
  lines: readonly Readonly<{ variant_id: string; quantity: number }>[]
  amount_paise: number
  postal_code: string
  province: string
  provider: PaymentProvider
  /** The mobile number a cash order goes to. A payment online holds none. */
  phone?: string | undefined
}>

export function contentHashOf(input: ContentHashInput): string {
  const lines = [...input.lines]
    .sort((a, b) => a.variant_id.localeCompare(b.variant_id))
    .map((line) => `${line.variant_id}:${line.quantity}`)
    .join(",")
  const canonical = [lines, input.amount_paise, input.postal_code, input.province, input.provider]
  if (input.phone !== undefined) canonical.push(input.phone)
  return createHash("sha256").update(canonical.join("|")).digest("hex")
}

/** The hash of a cart as the attempt reads it, for the provider the attempt pays with. */
export function contentHashOfCart(
  cart: Readonly<{
    lines: ContentHashInput["lines"]
    amount_paise: number
    postal_code: string | null
    province: string | null
    phone?: string | undefined
  }>,
  provider: PaymentProvider
): string {
  return contentHashOf({
    lines: cart.lines,
    amount_paise: cart.amount_paise,
    postal_code: cart.postal_code ?? "",
    province: cart.province ?? "",
    provider,
    phone: provider === "cod" ? (cart.phone ?? "") : undefined,
  })
}
