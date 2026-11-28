import { formatINR, paise, toPaise, type Paise } from "@artisankatha/shared"
import { z } from "zod"

/** How a cart is delivered: Medusa's id for it, the name a shopper reads, and what it costs. */
export type Delivery = Readonly<{ id: string; name: string; fee: Paise }>

/** The part of a Store API shipping option that a delivery is made from. Its amount is in rupees. */
export const StoreOption = z.object({ id: z.string(), name: z.string(), amount: z.number() })

type StoreOption = z.infer<typeof StoreOption>

/** The store's one way to deliver, from the options that Medusa offers a cart, or null. */
export function toDelivery(options: readonly StoreOption[]): Delivery | null {
  const [option] = options
  return option ? { id: option.id, name: option.name, fee: toPaise(option.amount) } : null
}

/** A delivery's fee as a shopper reads it. */
export function formatFee(fee: Paise): string {
  return fee === 0 ? "Free" : formatINR(fee)
}

/** What an order comes to: its pieces and their delivery. */
export function orderTotal(subtotal: Paise, fee: Paise): Paise {
  return paise(subtotal + fee)
}
