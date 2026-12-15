import { formatINR, toPaise, type Paise } from "../money"

// The store's fixed lists of values, each one reviewed in a pull request. A stock nature, a making
// method, a material and a spec may also be a value of the store's own, which the operator adds in
// Admin (../catalogue/values): what each value here behaves as is there. Any other value is a code
// change. The crafts have a file of their own beside this one (./crafts).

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

/**
 * What a piece may be made of. A key names one material, never a blend. "terracotta" is not one:
 * the old store's words use it as a colour.
 */
export const MATERIAL_KEYS = [
  "metal",
  "plant_fibre",
  "textile",
  "wood",
  "clay",
  "paper",
  "ceramic",
  "beads",
  "paint",
  "brass",
  "bell_metal",
  "copper",
  "sabai_grass",
  "bamboo",
  "cane",
  "jute",
  "cotton",
  "tussar_silk",
  "mulberry_silk",
  "wool",
  "papier_mache",
] as const
export type MaterialKey = (typeof MATERIAL_KEYS)[number]

/** What a piece's spec may state: its sizes, and a few things about a cloth or a finish. */
export const SPEC_KEYS = [
  "length",
  "width",
  "height",
  "diameter",
  "weight",
  "saree_length",
  "blouse_piece",
  "closure",
  "finish",
  "pattern",
  "fibre_count",
  "dye",
] as const
export type SpecKey = (typeof SPEC_KEYS)[number]

/** The specs that state a size. A shown piece has at least one, with its unit. */
export const SIZE_SPEC_KEYS: readonly SpecKey[] = [
  "length",
  "width",
  "height",
  "diameter",
  "saree_length",
]

/** How a piece was made. None stated is no method at all, so the list has no "unknown". */
export const MAKING_METHODS = [
  "hand_block_printed",
  "handwoven",
  "hand_embroidered",
  "hand_painted",
  "lost_wax_cast",
  "hand_plaited",
  "hand_carved",
  "wheel_thrown",
  "other",
] as const
export type MakingMethod = (typeof MAKING_METHODS)[number]

/** The loom a handwoven piece was woven on. */
export const LOOM_TYPES = ["pit", "frame", "jacquard_handloom", "unknown"] as const
export type LoomType = (typeof LOOM_TYPES)[number]

/** What one photograph of a piece shows. */
export const SHOT_TYPES = [
  "hero",
  "full",
  "detail",
  "scale",
  "reverse",
  "label",
  "context",
] as const
export type ShotType = (typeof SHOT_TYPES)[number]

/** Who took a photograph: the operator, the maker or seller, or someone else under a licence. */
export const IMAGE_SOURCES = ["operator_photo", "supplier_photo", "third_party"] as const
export type ImageSource = (typeof IMAGE_SOURCES)[number]
