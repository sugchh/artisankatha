import { phoneText } from "../address"
import type { Business } from "../business"
import type { CatalogProductDTO } from "../contracts/catalog"
import { pieces } from "../copy"
import { BUILT_IN_VALUES } from "./values"

// What India's Legal Metrology (Packaged Commodities) Rules, 2011 ask a seller to state of each
// piece: the rows of "Seller details" on its page, and the invoice's declaration page, which the
// parcel carries. Both state the same facts in the same words, so the words live once here.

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
export const TAX_NOTE = "inclusive of all taxes"

type Facts = CatalogProductDTO["facts"]

/** The words of the built-in spec for a saree's length, which is how the answer names a spec. */
const SAREE_LENGTH = BUILT_IN_VALUES.spec.get("saree_length")?.words

/**
 * How much the parcel holds: a saree's length in metres, whatever unit it was measured in, else how
 * many pieces what's included counts. A spec is named by its words, as the catalogue's answer names
 * it (ADR 0122).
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

/**
 * A phone number as the declaration writes it, "+91 74777 93196", with no-break spaces, so a line
 * never ends inside it.
 */
/** Who answers a complaint about a piece, as "Consumer care" states it: email, phone and hours. */
export function consumerCareLine(support: Pick<Business["support"], "email" | "phone" | "hours">) {
  return `${support.email}, ${phoneText(support.phone)}, ${support.hours}`
}

/**
 * The grievance officer after their name, as "Grievance officer" states them: the designation and
 * the email. The name comes first, and a page may link it to the grievance policy.
 */
export function grievanceOfficerDetails(
  officer: Pick<Business["grievance_officer"], "designation" | "email">
) {
  return `${officer.designation}, ${officer.email}`
}
