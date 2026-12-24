import { PAYMENT_PROVIDERS, paise } from "@artisankatha/shared"
import { z } from "@medusajs/framework/zod"

// What the order emails are written from: the order as it was when it was placed, kept on the
// notification's row, so a resend writes the same order (ADR 0139). It is the order view's shape
// (lib/order-view.ts), each line with its photograph's address. Every amount is in whole paise and
// every day an ISO calendar day, which the templates write out.

const amount = z.number().int().nonnegative().transform(paise)
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

/** A web address an email links to or shows, which every recipient's mail app opens. */
export const WebUrl = z.url({ protocol: /^https?$/ })

/** A line's photograph: a web address, which every recipient's mail app fetches. */
export const PhotographUrl = WebUrl

const OrderEmailItem = z.object({
  title: z.string(),
  option: z.string().nullable(),
  quantity: z.number().int().positive(),
  total_paise: amount,
  image_url: PhotographUrl.nullable(),
  /** Made after the order. The order view says no until it reads the piece's facts (slices 28 to 32). */
  made_to_order: z.boolean().default(false),
  /** What comes with the piece, a sentence each. */
  included: z.array(z.string()),
})

const OrderEmailAddress = z.object({
  first_name: z.string(),
  last_name: z.string(),
  address_1: z.string(),
  address_2: z.string(),
  landmark: z.string().nullable(),
  city: z.string(),
  province: z.string(),
  postal_code: z.string(),
  phone: z.string(),
})

export const OrderEmailData = z.object({
  display_id: z.number().int().positive(),
  /** The shopper's email: the account's, or the order's own when no account placed it, which only the alert shows. */
  email: z.string(),
  items: z.array(OrderEmailItem).min(1),
  address: OrderEmailAddress,
  payment_method: z.enum(PAYMENT_PROVIDERS),
  totals: z.object({
    subtotal_paise: amount,
    discount_paise: amount,
    delivery_paise: amount,
    total_paise: amount,
    // An order edited since it was paid (ADR 0194).
    taken_out_paise: amount.optional(),
    unpaid_paise: amount.optional(),
  }),
  promise: z
    .object({ dispatch_by: isoDate, window_start: isoDate, window_end: isoDate })
    .nullable(),
})

export type OrderEmailData = z.infer<typeof OrderEmailData>

/**
 * What the shopper's order emails add: the account's first name, which may be empty, and the link
 * to the order.
 */
export const ShopperOrderEmailData = OrderEmailData.extend({
  first_name: z.string(),
  order_url: WebUrl,
})
