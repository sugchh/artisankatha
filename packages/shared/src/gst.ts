import { istDate } from "./dates"
import { findIndianState } from "./india"
import { paise, type Paise } from "./money"

// The store's GST rules, in one home for both apps (ADR 0117): the dated rate table, the rate for a
// class and a per-piece price, the supply type that splits tax into CGST and SGST or IGST, and the
// rate delivery takes. The paise arithmetic of an invoice line comes with the invoices (slice 64).
// Nothing here reads the clock: a rule that depends on the date takes it as an argument.
//
// The rates are the 56th GST Council's, in force from 22 September 2025: the crafts this store
// sells moved from 12% to 5% or 18%, so there is no flat_12, while imitation jewellery (HSN 7117)
// stayed at 3%. A Council change is a new row with a later date, not new code.

/** The classes a piece's gst_rate_class can carry. */
export const GST_RATE_CLASSES = ["flat_3", "flat_5", "apparel_threshold", "flat_18"] as const
export type GstRateClass = (typeof GST_RATE_CLASSES)[number]

/** A GST rate in basis points (500 is 5%), branded so a percentage can't be passed by mistake. */
export type RateBp = number & { readonly __brand: "RateBp" }

type GstRateRow = Readonly<{
  rate_class: GstRateClass
  /** The IST calendar day the row applies from, YYYY-MM-DD. */
  effective_from: string
  rate_bp: RateBp
  /**
   * A threshold class: the per-piece taxable value at rate_bp up to which rate_bp applies; above
   * it, rate_bp_above applies instead.
   */
  threshold?: Readonly<{ taxable_paise_max: Paise; rate_bp_above: RateBp }>
}>

export const GST_RATE_TABLE: readonly GstRateRow[] = [
  // Imitation jewellery, HSN 7117.
  { rate_class: "flat_3", effective_from: "2025-09-22", rate_bp: 300 as RateBp },
  { rate_class: "flat_5", effective_from: "2025-09-22", rate_bp: 500 as RateBp },
  // Apparel and made-up textiles: 5% while one piece's taxable value after discount is at most
  // ₹2,500, else 18%.
  {
    rate_class: "apparel_threshold",
    effective_from: "2025-09-22",
    rate_bp: 500 as RateBp,
    threshold: { taxable_paise_max: 250000 as Paise, rate_bp_above: 1800 as RateBp },
  },
  { rate_class: "flat_18", effective_from: "2025-09-22", rate_bp: 1800 as RateBp },
]

// Newest first, so the first row of a class in force on a day is the one that applies.
const ROWS_NEWEST_FIRST = [...GST_RATE_TABLE].sort((a, b) =>
  b.effective_from.localeCompare(a.effective_from)
)

/**
 * The rate for one piece of a class, sold at a tax-inclusive price after discount, at an instant:
 * the class's row in force on that IST day. An instant before the first row throws, since the
 * store never sold then.
 */
export function gstRateBp(rateClass: GstRateClass, unitPricePaise: Paise, at: Date): RateBp {
  const day = istDate(at)
  const row = ROWS_NEWEST_FIRST.find(
    (candidate) => candidate.rate_class === rateClass && candidate.effective_from <= day
  )
  if (!row) throw new RangeError(`No GST rate for ${rateClass} on ${day}`)
  if (!row.threshold) return row.rate_bp
  return taxablePaise(unitPricePaise, row.rate_bp) <= row.threshold.taxable_paise_max
    ? row.rate_bp
    : row.threshold.rate_bp_above
}

/**
 * The taxable value inside a tax-inclusive amount at a rate, rounded half up once:
 * total × 10000 / (10000 + rate), in whole numbers, so no float reaches the rounding.
 */
function taxablePaise(totalPaise: Paise, rateBp: RateBp): Paise {
  paise(totalPaise)
  if (totalPaise < 0) {
    throw new RangeError(`A GST amount can't be negative paise: ${String(totalPaise)}`)
  }
  const denominator = 10000 + rateBp
  return paise(Math.floor((2 * totalPaise * 10000 + denominator) / (2 * denominator)))
}

/**
 * Whether the place of supply (the delivery state) is the state the stock leaves from, where the
 * tax splits into CGST and SGST, or another state, where it is one IGST amount.
 */
export const SUPPLY_TYPES = ["intra_state", "inter_state"] as const
export type SupplyType = (typeof SUPPLY_TYPES)[number]

/**
 * The supply type of a delivery from the warehouse's state. Both are states as an address keeps
 * them ("in-wb"), or any spelling findIndianState knows. A state it can't place throws, so a
 * wrong place of supply never reaches a tax line as a guessed IGST.
 */
export function supplyTypeOf(deliveryProvince: string, stockProvince: string): SupplyType {
  return stateCode(deliveryProvince) === stateCode(stockProvince) ? "intra_state" : "inter_state"
}

function stateCode(province: string): string {
  const state = findIndianState(province)
  if (!state) throw new RangeError(`Unknown Indian state: ${JSON.stringify(province)}`)
  return state.code
}

export type GstCode = "CGST" | "SGST" | "IGST"

export type GstTaxLine = Readonly<{ code: GstCode; rate_bp: RateBp }>

/**
 * The tax lines of one supply at a rate: CGST and SGST at half the rate each inside the state, one
 * IGST line at the whole rate across a state line.
 */
export function gstTaxLines(rateBp: RateBp, supply: SupplyType): readonly GstTaxLine[] {
  if (supply === "inter_state") return [{ code: "IGST", rate_bp: rateBp }]
  const half = (rateBp / 2) as RateBp
  return [
    { code: "CGST", rate_bp: half },
    { code: "SGST", rate_bp: half },
  ]
}

/** Basis points as the percentage Medusa's tax lines keep: 250 is 2.5. */
export function percentFromRateBp(rateBp: RateBp): number {
  return rateBp / 100
}

/**
 * The rate delivery is taxed at: the highest rate among the pieces it carries, since delivery
 * follows the goods (a composite supply). With no pieces there is nothing to follow, so zero.
 */
export function shippingGstRateBp(itemRateBps: readonly RateBp[]): RateBp {
  return itemRateBps.reduce<number>((highest, rate) => Math.max(highest, rate), 0) as RateBp
}
