import { formatINR, paise, toPaise, type Paise } from "@artisankatha/shared"
import { z } from "zod"

/**
 * How a cart is delivered: Medusa's id for it, the name a shopper reads, what it costs, and the sum
 * of the pieces from which it costs nothing, or null when no price of the option is free.
 */
export type Delivery = Readonly<{ id: string; name: string; fee: Paise; freeFrom: Paise | null }>

/** One price of a shipping option, with the rules that say when it applies, each value as text. */
const StorePrice = z.object({
  amount: z.number(),
  currency_code: z.string(),
  price_rules: z.array(
    z.object({ attribute: z.string(), operator: z.string(), value: z.string() })
  ),
})

type StorePrice = z.infer<typeof StorePrice>

/** The part of a Store API shipping option that a delivery is made from, its amounts in rupees. */
export const StoreOption = z.object({
  id: z.string(),
  name: z.string(),
  amount: z.number(),
  // A price list this store can't read costs the free-delivery sentence, never the fee.
  prices: z.array(StorePrice).catch([]),
})

type StoreOption = z.infer<typeof StoreOption>

/** A rule's sum in paise, or null for text that is no rupee amount, such as Admin's "1e+21". */
function sumOf(value: string): Paise | null {
  try {
    return toPaise(value)
  } catch {
    return null
  }
}

/**
 * The least sum of pieces that a free price of the option applies from: a rupee price of nought
 * whose one rule is the cart's item total at that sum or more, as `set-up-delivery` writes it. A
 * price with any other rule, or a sum that is no amount, promises nothing the bag can say.
 */
function freeFromOf(prices: readonly StorePrice[]): Paise | null {
  const thresholds = prices.flatMap(({ amount, currency_code, price_rules }) => {
    const [rule, ...others] = price_rules
    const isFreeFrom =
      amount === 0 &&
      currency_code === "inr" &&
      others.length === 0 &&
      rule?.attribute === "item_total" &&
      rule.operator === "gte"
    const sum = isFreeFrom ? sumOf(rule.value) : null
    return sum === null ? [] : [sum]
  })
  return thresholds.length > 0 ? paise(Math.min(...thresholds)) : null
}

/** The store's one way to deliver, from the options that Medusa offers a cart, or null. */
export function toDelivery(options: readonly StoreOption[]): Delivery | null {
  const [option] = options
  if (!option) return null
  return {
    id: option.id,
    name: option.name,
    fee: toPaise(option.amount),
    freeFrom: freeFromOf(option.prices),
  }
}

/** A delivery's fee as a shopper reads it. */
export function formatFee(fee: Paise): string {
  return fee === 0 ? "Free" : formatINR(fee)
}

/** What an order comes to: its pieces and their delivery. */
export function orderTotal(subtotal: Paise, fee: Paise): Paise {
  return paise(subtotal + fee)
}

/** A row of an order's sums: its name, and the amount written out. */
export type SummaryRow = Readonly<{ label: string; amount: string }>

/**
 * What an order summary shows: its rows, the subtotal first, then the total, or none while Medusa
 * offers no way to deliver, and what is left to free delivery.
 */
export type OrderSums = Readonly<{
  rows: readonly [SummaryRow, ...SummaryRow[]]
  total: SummaryRow | null
  note: string | null
}>

/**
 * An order's sums: the subtotal and Medusa's fee over their total, with what the pieces still
 * need for free delivery while Medusa charges for it. While Medusa offers no way to deliver, the
 * subtotal stands alone, with no total.
 */
export function orderSums(subtotal: Paise, delivery: Delivery | null): OrderSums {
  const pieces = { label: "Subtotal", amount: formatINR(subtotal) }
  if (!delivery) return { rows: [pieces], total: null, note: null }
  const free = freeDelivery(subtotal, delivery)
  return {
    rows: [pieces, { label: "Delivery", amount: formatFee(delivery.fee) }],
    total: { label: "Total", amount: formatINR(orderTotal(subtotal, delivery.fee)) },
    note: free && !free.met ? free.text : null,
  }
}

/** Where the pieces stand against free delivery: whether they have it, in a sentence. */
export type FreeDelivery = Readonly<{ met: boolean; text: string }>

/**
 * Whether delivery is free for these pieces, or what they still need for it. Null when Medusa
 * never makes it free, or still charges past the sum it names, so nothing is promised.
 */
export function freeDelivery(subtotal: Paise, { fee, freeFrom }: Delivery): FreeDelivery | null {
  if (fee === 0) return { met: true, text: "Your bag now gets free delivery." }
  const short = freeFrom === null ? 0 : freeFrom - subtotal
  if (short <= 0) return null
  return { met: false, text: `Add ${formatINR(paise(short))} more for free delivery.` }
}
