import { addCalendarDays, type IsoDate } from "./dates"
import { formatINR, paise, type Paise } from "./money"
import { SUPPORT_HOURS } from "./support"

// The business record (ADR 0125): each fact about the business that a page, a rule or a script
// reads, written once. It changes in a pull request and goes out with a release, so a policy's
// words and the number they state never part. The schema in business.schema.ts holds each value to
// its shape, such as a GSTIN's 15 characters, and the record's test runs it: the record stays plain
// data, so a module the browser loads can read it without the schema's code. What the operator
// changes without a release is in the store switches (metadata.ts). The privacy contact comes with
// the slice that reads it (78).

/** Where a body is registered. */
export type RegisteredAddress = Readonly<{
  line1: string
  line2?: string | undefined
  city: string
  state: string
  /** The state's ISO 3166-2 code: "IN-WB". The invoice states the seller's state by it. */
  state_code: string
  postal_code: string
  country: "IN"
}>

export type Business = Readonly<{
  /** The name the store trades under, as search engines read it from the store's structured data. */
  trade_name: string
  /** The body that sells the pieces and writes the invoices: the holder of the GSTIN. */
  legal_name: string
  /** The body the store is a project of, and the seller works under. */
  project_of: string
  gstin: string
  /** The address of that registration, spelled as its certificate spells it. */
  registered_address: RegisteredAddress
  /** Who answers a complaint the support couldn't settle, as India's E-Commerce Rules ask. */
  grievance_officer: Readonly<{ name: string; designation: string; email: string; phone: string }>
  /**
   * Who packs and sells a piece, as the Legal Metrology Rules ask for it beside the piece's facts.
   */
  legal_maker_line: string
  /** Where a shopper asks for help, each number with its country code, and when someone answers. */
  support: Readonly<{ email: string; phone: string; whatsapp: string; hours: string }>
  /**
   * What delivery costs, and the sum of pieces from which it is free. setup-store gives Medusa
   * both.
   */
  shipping: Readonly<{ flat_fee_paise: Paise; free_threshold_paise: Paise }>
  /** Cash on delivery: whether the store offers it, and the most an order may come to. */
  cod: Readonly<{ enabled: boolean; max_order_paise: Paise }>
  /**
   * How much one shopper can hold, order in cash and have sent back at one time (ADR 0195): the pieces
   * of an order paid online; the payment holds of a day that nobody paid for; the payments of a day that
   * went back because the bag changed after paying; and the cash orders that are still on their way,
   * which count for a mobile number too. One mailbox is one shopper (ADR 0210).
   */
  pay_limits: Readonly<{
    online_pieces: number
    unpaid_holds_a_day: number
    payments_back_a_day: number
    open_cash_orders: number
  }>
  /**
   * The days after delivery in which a shopper can ask to send a piece back, what the pickup of a
   * changed mind costs, and whether a damaged or wrong piece's refund includes the delivery fee.
   */
  returns: Readonly<{
    window_days: number
    changed_mind_pickup_fee_paise: Paise
    refund_original_shipping_on_legal_floor: boolean
  }>
  /** Until when an order can be cancelled, as a sentence goes on from "You can cancel". */
  cancellation_rule: string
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
  /** The bar's sentences over the header: two at most, and none hides the bar. */
  announcement: readonly string[]
  /** What the stall is, in a sentence or two: the footer's. */
  blurb: string
  /**
   * The pickup location every parcel is booked from, by its name in Shiprocket's panel. setup-store's
   * --check compares its address with the warehouse's.
   */
  shiprocket_pickup_location: string
}>

const legal_name = "SPECTRA"
const registered_address: RegisteredAddress = {
  line1: "88A/1 Bosepukor Road",
  city: "Kolkata",
  state: "West Bengal",
  state_code: "IN-WB",
  postal_code: "700042",
  country: "IN",
}
const shipping: Business["shipping"] = {
  flat_fee_paise: paise(9_900),
  free_threshold_paise: paise(150_000),
}
// Up to ₹5,000, far below the ₹2 lakh that a business may take in cash (Income-tax Act, s. 269ST).
const cod: Business["cod"] = { enabled: true, max_order_paise: paise(500_000) }
// The owner's numbers of 23 December 2026 (ADR 0195). Every rule, page and sentence reads them here.
const pay_limits: Business["pay_limits"] = {
  online_pieces: 10,
  unpaid_holds_a_day: 6,
  payments_back_a_day: 3,
  open_cash_orders: 3,
}

/** Cash on delivery's limit as a phrase: "Cash on delivery on bags up to ₹5,000". */
export function codUpTo(offer: Business["cod"]): string {
  return `Cash on delivery on bags up to ${formatINR(offer.max_order_paise)}`
}

/** The free delivery's sum as a phrase: "Free delivery from ₹1,500". */
export function freeDeliveryFrom(delivery: Business["shipping"]): string {
  return `Free delivery from ${formatINR(delivery.free_threshold_paise)}`
}

/**
 * The bar's two sentences, each written from the number the record holds, so a changed number
 * changes its sentence. Cash on delivery's shows only while the record offers it.
 */
export function announcementFor(offer: Business["cod"], delivery: Business["shipping"]): string[] {
  return [...(offer.enabled ? [codUpTo(offer)] : []), freeDeliveryFrom(delivery)]
}

/**
 * A changed mind's free pickup as a promise, "Free pickup if you return within 7 days", or null
 * while the record charges for it.
 */
export function freePickupWithin(returns: Business["returns"]): string | null {
  return returns.changed_mind_pickup_fee_paise === 0
    ? `Free pickup if you return within ${returns.window_days} days`
    : null
}

const project_of = "Nanritam"

export const BUSINESS: Business = {
  trade_name: "ArtisanKatha",
  legal_name,
  project_of,
  gstin: "19ACZFS8610F1ZG",
  registered_address,
  // The office's number: the officer's own is never published.
  grievance_officer: {
    name: "Somsuvra Chatterjee",
    designation: "Partner, SPECTRA",
    email: "spectra2016.spectra@gmail.com",
    phone: "+918335045430",
  },
  legal_maker_line: `Packed and marketed by ${legal_name}, ${registered_address.line1}, ${registered_address.city} ${registered_address.postal_code}, ${registered_address.state}`,
  support: {
    email: "sugamtele111@gmail.com",
    phone: "+917477793196",
    whatsapp: "+917477793196",
    hours: SUPPORT_HOURS,
  },
  shipping,
  cod,
  pay_limits,
  returns: {
    window_days: 7,
    changed_mind_pickup_fee_paise: paise(0),
    refund_original_shipping_on_legal_floor: true,
  },
  cancellation_rule: "until your order is packed",
  // Every order goes out on the next dispatch day, and the window keeps two days in hand.
  dispatch: { cutoff_hour_ist: 0, festive_buffer_days: 2 },
  merchandising: { new_badge_days: 21, small_batch_show_count_max: 5 },
  announcement: announcementFor(cod, shipping),
  blurb: `ArtisanKatha is a project of ${project_of}. It helps artisans from different regions of India earn a decent livelihood by selling their crafts.`,
  // The nickname of the pickup location in Shiprocket's panel, which holds the warehouse's address
  // at Para, Purulia.
  shiprocket_pickup_location: "Para, Purulia",
}

/** An address as its lines, the last one the city, the state and the PIN code. */
export function registeredAddressLines(address: RegisteredAddress): string[] {
  return [
    address.line1,
    ...(address.line2 ? [address.line2] : []),
    `${address.city}, ${address.state} ${address.postal_code}`,
  ]
}

/**
 * The last day a change-of-mind return can be asked for: the record's window, counted in calendar
 * days from the day the order was delivered, that day still open.
 */
export function returnLastDay(
  delivered: IsoDate,
  returns: Business["returns"] = BUSINESS.returns
): IsoDate {
  return addCalendarDays(delivered, returns.window_days)
}

/** The link that opens a chat with a number on WhatsApp. WhatsApp takes the digits alone. */
export function whatsAppHref(number: string): string {
  return `https://wa.me/${number.replace(/\D/g, "")}`
}
