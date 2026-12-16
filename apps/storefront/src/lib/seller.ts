import {
  BUSINESS,
  formatINR,
  formatIndianMobile,
  registeredAddressLines,
} from "@artisankatha/shared"

// The seller in words, as Help, the policies and the piece's page each write it, from the business
// record: the address on one line, what happens to a complaint, what a changed mind's pickup
// costs, and the links of a contact. The hours are in packages/shared/src/support.ts.

/** The registered address on one line: "88A/1 Bosepukor Road, Kolkata, West Bengal 700042". */
export const REGISTERED_ADDRESS = registeredAddressLines(BUSINESS.registered_address).join(", ")

/** How soon a complaint is acknowledged and settled: the E-Commerce Rules' own limits. */
export const GRIEVANCE_WINDOWS = { acknowledge: "48 hours", resolve: "one month" } as const

export const GRIEVANCE_RESPONSE = `We acknowledge a complaint within ${GRIEVANCE_WINDOWS.acknowledge} and resolve it within ${GRIEVANCE_WINDOWS.resolve}.`

/** What the pickup of a changed mind's return costs, as a word inside a sentence: "free". */
export const PICKUP_PRICE =
  BUSINESS.returns.changed_mind_pickup_fee_paise === 0
    ? "free"
    : formatINR(BUSINESS.returns.changed_mind_pickup_fee_paise)

export const mailtoHref = (address: string) => `mailto:${address}`

/**
 * A phone number as a page writes it, "+91 74777 93196", with no-break spaces, so a line never
 * ends inside it and a shopper who dials it reads it whole.
 */
export const phoneText = (number: string) => formatIndianMobile(number).replaceAll(" ", "\u00a0")

/** A phone number's link, from the number with its country code. */
export const telHref = (number: string) => `tel:${number}`
