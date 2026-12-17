import {
  ADDRESS_FIELD_ERRORS,
  PincodeResponse,
  customerMessage,
  type PaymentMode,
  type PincodeDTO,
} from "@artisankatha/shared"

import { sessionHeaders } from "@/lib/data/session"
import { clientIpHeaders, isRateLimited, pincodePath, readStore } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

// The backend's delivery check for a PIN code, GET /store/pincodes/:pincode, read at request time
// only: a piece's page asks it for the variant chosen, and the checkout for its bag and the way to
// pay. The route counts each request by the shopper's address, so every read carries it, and a bag
// that has a customer answers that customer's token alone (ADR 0098). Both refuse a lookup the
// same ways, written here once.

/** What a lookup asks about: a piece's chosen variant, or none; or the checkout's bag. */
export type PincodeAsk =
  | Readonly<{ kind: "piece"; variantId: string | null }>
  | Readonly<{ kind: "bag"; cartId: string; mode: PaymentMode }>

/**
 * The route's answer for a PIN code. A piece's page asks as for paying online, since the shopper
 * hasn't chosen, and the checkout as the way to pay that is chosen, with the signed-in shopper's
 * token, since the bag is theirs.
 */
export async function readPincode(pincode: string, ask: PincodeAsk): Promise<PincodeDTO> {
  const ip = await clientIpHeaders()
  if (ask.kind === "piece") {
    const variant = ask.variantId ? { variant_id: [ask.variantId] } : {}
    return readStore(PincodeResponse, pincodePath(pincode), { mode: "prepaid", ...variant }, ip)
  }
  const query = { mode: ask.mode, cart_id: ask.cartId }
  const headers = { ...ip, ...(await sessionHeaders()) }
  return readStore(PincodeResponse, pincodePath(pincode), query, headers)
}

/** A lookup's refusal: a PIN code off the rule, the route's limit, or a route that couldn't answer. */
export type PinLookupFailure = Readonly<{
  ok: false
  code: "invalid_pincode" | "rate_limited" | "lookup_failed"
  message: string
  pincode: string
}>

/** What a shopper reads when the route can't be read. */
const LOOKUP_FAILED = "We couldn't check delivery just now. Try again in a moment."

/**
 * A PIN code typed off the rule, refused before any read, in the address rule's words. The answer
 * gives back no more of what was posted than a PIN code takes as people write it, six digits and
 * a space ("700 029"), so a long post isn't sent back whole.
 */
export function invalidPin(pincode: string): PinLookupFailure {
  const message = ADDRESS_FIELD_ERRORS.postal_code
  return { ok: false, code: "invalid_pincode", message, pincode: pincode.slice(0, 7) }
}

/** A lookup that failed: the limit's shared words, or the plain failure, reported by its label. */
export function pinLookupFailure(error: unknown, pincode: string, label: string): PinLookupFailure {
  if (isRateLimited(error)) {
    return { ok: false, code: "rate_limited", message: customerMessage("rate_limited"), pincode }
  }
  reportFailure(label, error)
  return { ok: false, code: "lookup_failed", message: LOOKUP_FAILED, pincode }
}
