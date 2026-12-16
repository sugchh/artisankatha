import { BUILT_IN_VALUES, type CatalogProductDTO } from "@artisankatha/shared"

import { pieces } from "@/lib/copy"

// What India's Legal Metrology (Packaged Commodities) Rules, 2011 ask a seller to state beside each
// piece: the rows of "Seller details" on its page. The invoice states the same facts in the same
// words, and these move to the shared package with it (slice 64).

/** The word before each fact. */
export const SELLER_DETAIL_TERMS = {
  generic_name: "Generic name",
  net_quantity: "Net quantity",
  mrp: "MRP",
  country_of_origin: "Country of origin",
  consumer_care: "Consumer care",
  grievance_officer: "Grievance officer",
  sku: "Piece code",
} as const

/** Every piece the store sells is made in India. */
export const COUNTRY_OF_ORIGIN = "India"

/** The Rules' own words after an MRP. */
export const TAX_NOTE = "inclusive of taxes"

type Facts = CatalogProductDTO["facts"]

/** The words of the built-in spec for a saree's length, which is how the answer names a spec. */
const SAREE_LENGTH = BUILT_IN_VALUES.spec.get("saree_length")?.words

/**
 * How much the parcel holds: a saree's length in metres, whatever unit it was measured in, else how
 * many pieces what's included counts.
 */
export function netQuantity({
  specs,
  whats_included,
}: Pick<Facts, "specs" | "whats_included">): string {
  const length = specs.find(({ term }) => term === SAREE_LENGTH)
  if (length) {
    const centimetres = length.unit === "cm" ? Number(length.value) : Number.NaN
    if (Number.isFinite(centimetres)) return `${Number((centimetres / 100).toFixed(2))} m`
    return length.unit ? `${length.value} ${length.unit}` : length.value
  }
  return pieces(whats_included.items.reduce((sum, { quantity }) => sum + quantity, 0))
}
