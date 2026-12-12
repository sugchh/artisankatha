import { formatINR, toPaise, type Paise } from "../money"

// The store's fixed lists of values, each one reviewed in a pull request and never typed in Admin.
// The old store's file holds a dozen of them. The price bands come first, with the filters, and
// the rest come with the facts a piece's page shows in round 3.

export type PriceBand = Readonly<{
  /** The value of the `price` filter in an address: `?price=1000-2999`. */
  key: string
  /** The words a shopper reads beside its checkbox. */
  label: string
  min_paise: Paise
  /** The first price above the band, or null for the top band, which has no end. */
  max_paise: Paise | null
}>

// The four bands of 05 §7.26, in price order. The labels come from the one money formatter, so
// they read as every other price does.
const band = (
  key: string,
  label: string,
  minRupees: number,
  maxRupees: number | null
): PriceBand => ({
  key,
  label,
  min_paise: toPaise(minRupees),
  max_paise: maxRupees === null ? null : toPaise(maxRupees),
})
const inr = (rupees: number) => formatINR(toPaise(rupees))

export const PRICE_BANDS: readonly PriceBand[] = [
  band("under-1000", `Under ${inr(1000)}`, 0, 1000),
  band("1000-2999", `${inr(1000)} to ${inr(2999)}`, 1000, 3000),
  band("3000-9999", `${inr(3000)} to ${inr(9999)}`, 3000, 10000),
  band("10000-and-over", `${inr(10000)} and over`, 10000, null),
]

/** The one band a price falls in. */
export function priceBandOf(paise: Paise): PriceBand {
  const band = PRICE_BANDS.find(
    (candidate) =>
      paise >= candidate.min_paise && (candidate.max_paise === null || paise < candidate.max_paise)
  )
  // Every price of zero or more falls in a band. A price below zero goes in the lowest.
  return band ?? (PRICE_BANDS[0] as PriceBand)
}

/**
 * How a piece comes to be in stock: the only one there is, one of a small batch, or made once a
 * shopper orders it.
 */
export const STOCK_NATURES = ["one_of_a_kind", "small_batch", "made_to_order"] as const
export type StockNature = (typeof STOCK_NATURES)[number]
