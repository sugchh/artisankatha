import { isIndianPin } from "@artisankatha/shared"

import { lookupAnswer, type DeliveryLookupAnswer } from "@/lib/checkout"
import { readPincode, type PincodeAsk } from "@/lib/data/pincode"
import { reportFailure } from "@/lib/report"

// A saved PIN code answered on the server as its page renders, so the form opens with the answer
// and asks nothing as it opens. The checkout asks about its bag as for paying online, the way
// chosen as it opens, so the dates and cash on delivery stand without the PIN code typed again;
// an address's Edit asks with no bag (ADR 0136). The city and the state that the answer would fill
// count as the PIN code's own, and follow a new one. A PIN code off the rule has no answer, and a
// read that fails is reported by the page's label and leaves the form to ask as the shopper types.

/** The saved PIN code's answer, or null when it has none. */
export async function readSavedPinAnswer(
  pincode: string,
  ask: PincodeAsk,
  label: string
): Promise<DeliveryLookupAnswer | null> {
  if (!isIndianPin(pincode)) return null
  try {
    return lookupAnswer(pincode, await readPincode(pincode, ask))
  } catch (error) {
    reportFailure(label, error)
    return null
  }
}

/** What an address's form asks the route about: no piece and no bag, only the PIN code's place. */
export const NO_BAG: PincodeAsk = { kind: "piece", variantId: null }
