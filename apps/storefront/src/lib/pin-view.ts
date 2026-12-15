import type { CodChoice, DeliveryLookupAnswer } from "@/lib/checkout"

// The checkout island's view of a PIN code's answer, apart from lib/checkout.ts, whose address
// schemas would bring zod into the island's script.

/** A lookup of a PIN code that got no answer for it, as the island holds one. */
type LookupFailure = Readonly<{ ok: false; pincode: string }>

/**
 * What the checkout shows for the PIN code the delivery is for: its answer, or its lookup that got
 * none, and from them the PIN field's line, served as its help and unserved as its error, and cash
 * on delivery, which waits for the answer. A lookup of a PIN code the shopper has moved on from
 * says nothing.
 */
export type PinView<Failure extends LookupFailure> = Readonly<{
  answer: DeliveryLookupAnswer | null
  failure: Failure | null
  /** Nobody serves the PIN code. */
  unserved: boolean
  /** The PIN field's help: that the PIN code is served. */
  note: string | undefined
  /** The PIN field's error: the refusal. */
  error: string | undefined
  cod: CodChoice
}>

/** The checkout's view of the PIN code `pin` from the last lookup, and cash's reason before one. */
export function pinView<Failure extends LookupFailure>(
  lookup: DeliveryLookupAnswer | Failure | null,
  pin: string,
  codBeforePin: string
): PinView<Failure> {
  const answer = lookup?.ok === true && lookup.pincode === pin ? lookup : null
  const failure = lookup?.ok === false && lookup.pincode === pin ? lookup : null
  const unserved = answer !== null && !answer.serviceable
  const line = answer?.delivery.note
  return {
    answer,
    failure,
    unserved,
    note: unserved ? undefined : line,
    error: unserved ? line : undefined,
    cod: answer ? answer.cod : { offered: false, reason: codBeforePin },
  }
}
