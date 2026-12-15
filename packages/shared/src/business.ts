import { paise, type Paise } from "./money"

// The business record: the facts about the business that the store's rules read, kept once, in the
// repo. Only its trade name, its WhatsApp number, its cash-on-delivery part, its dispatch rules and
// its two numbers for cards exist so far. The rest comes with the pages that show it (slice 46).

export type Business = Readonly<{
  /** The name the store trades under, as search engines read it from the store's structured data. */
  trade_name: string
  /** Where a shopper asks for help: the number on WhatsApp, with its country code. */
  support: Readonly<{ whatsapp: `+91${string}` }>
  /** Cash on delivery: whether the store offers it, and the most an order may come to. */
  cod: Readonly<{ enabled: boolean; max_order_paise: Paise }>
  /**
   * What the delivery promise counts from: the IST hour before which an order counts from today,
   * 0 for never, and the days added to the end of the window for the couriers' slow seasons.
   */
  dispatch: Readonly<{ cutoff_hour_ist: number; festive_buffer_days: number }>
  /**
   * How long a piece carries its "Arrived" badge, in days from its batch's day, and the most a
   * small batch states as a count: above it, "In stock".
   */
  merchandising: Readonly<{ new_badge_days: number; small_batch_show_count_max: number }>
}>

export const BUSINESS: Business = {
  trade_name: "ArtisanKatha",
  support: { whatsapp: "+917477793196" },
  // Up to ₹5,000, far below the ₹2 lakh that a business may take in cash (Income-tax Act, s. 269ST).
  cod: { enabled: true, max_order_paise: paise(500_000) },
  // Every order goes out on the next dispatch day, and the window keeps two days in hand.
  dispatch: { cutoff_hour_ist: 0, festive_buffer_days: 2 },
  merchandising: { new_badge_days: 21, small_batch_show_count_max: 5 },
}

/** The link that opens a chat with a number on WhatsApp. WhatsApp takes the digits alone. */
export function whatsAppHref(number: string): string {
  return `https://wa.me/${number.replace(/\D/g, "")}`
}
