import { formatINR, formatINRTakenOff, paise, type Paise } from "./money"

// The order as its buyer follows it: the stages it passes, the steps its timeline walks, and its
// sums. The backend's order view answers in these words, and the order's page writes them.

// Where the order stands: placed when it exists; packed once Medusa holds its fulfilment, shipped
// and delivered from that fulfilment's dates; cancelled when the operator cancels it in Admin.
export const ORDER_STAGES = ["placed", "packed", "shipped", "delivered", "cancelled"] as const
export type OrderStage = (typeof ORDER_STAGES)[number]

// The steps the order's timeline walks: placed; for cash on delivery, confirmed with the buyer by
// phone before anything is packed; packed; shipped, "On its way"; and delivered, "At your door".
// Each is done on a day, the one current step is where the order stands, and the rest are to come.
export const ORDER_STEPS = ["placed", "confirmed", "packed", "shipped", "delivered"] as const
export type OrderStep = (typeof ORDER_STEPS)[number]

export const ORDER_STEP_STATES = ["done", "current", "upcoming"] as const
export type OrderStepState = (typeof ORDER_STEP_STATES)[number]

/** An order's sums, every amount in paise. */
export type OrderTotals = Readonly<{
  subtotal_paise: Paise
  discount_paise: Paise
  delivery_paise: Paise
  total_paise: Paise
}>

/**
 * The sums from the three amounts an order carries: its pieces before any discount, the delivery,
 * and what the buyer was charged, which no refund lowers. The discount is what the first two
 * exceed the charge by, so a promotion's rounding falls on its row and the rows add up.
 */
export function orderTotals(subtotal: Paise, delivery: Paise, charged: Paise): OrderTotals {
  return {
    subtotal_paise: subtotal,
    discount_paise: paise(Math.max(0, subtotal + delivery - charged)),
    delivery_paise: delivery,
    total_paise: charged,
  }
}

/** The delivery's amount as a summary writes it: "Free" at nought. */
export function deliveryAmount(delivery: Paise): string {
  return delivery === 0 ? "Free" : formatINR(delivery)
}

/** A summary's rows above its total: Subtotal, Discount while there is one, and Delivery. */
export function summaryRows(
  totals: OrderTotals
): readonly Readonly<{ label: string; amount: string }>[] {
  return [
    { label: "Subtotal", amount: formatINR(totals.subtotal_paise) },
    ...(totals.discount_paise > 0
      ? [{ label: "Discount", amount: formatINRTakenOff(totals.discount_paise) }]
      : []),
    { label: "Delivery", amount: deliveryAmount(totals.delivery_paise) },
  ]
}
