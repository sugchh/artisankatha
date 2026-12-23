import type { PaymentProvider } from "@artisankatha/shared"
import { useState, useTransition } from "react"

import { PIN_PATTERN } from "@/components/commerce/address-fields"
import { useGuardedActionState, type GuardFailure } from "@/lib/action-state"
import { lookupDeliveryPin, type DeliveryLookupState } from "@/lib/actions/checkout"
import type { DeliveryLookupAnswer } from "@/lib/checkout"
import { pinView } from "@/lib/pin-view"

/** A PIN code's lookup that got no answer, or a page left open across a deploy, for its PIN code. */
const failedLookup = (formData: FormData, failure: GuardFailure): DeliveryLookupState => ({
  ok: false,
  ...failure,
  pincode: String(formData.get("postal_code") ?? ""),
})

/** A lookup's answer when it is a refusal, as the Delivery section shows it. */
export type LookupRefusal = Extract<DeliveryLookupState, { ok: false }>

/** The PIN code typed, while it is a whole one: a PIN code half typed has no answer to find. */
const wholePin = (typed: string) => (PIN_PATTERN.test(typed) ? typed : "")

/**
 * The PIN code's lookup for the bag (lookupDeliveryPin): its last answer, the PIN code typed in a
 * new address's field, the way to pay chosen, and what the island shows for the PIN code the
 * delivery is for, the chosen saved address's or the one typed. Where nobody can pay online, or this
 * shopper can't just now, cash on delivery is the one way to pay, chosen.
 */
export function usePinLookup({
  initialLookup,
  openingPin,
  savedPin,
  codBeforePin,
  online,
}: Readonly<{
  initialLookup: DeliveryLookupAnswer | null
  /** The new address's PIN code as the page opens. */
  openingPin: string
  /** The chosen saved address's PIN code, or null for a new address. */
  savedPin: string | null
  codBeforePin: string
  /** Whether the shopper can pay online. */
  online: boolean
}>) {
  const [lookup, lookupAction, asking] = useGuardedActionState(
    lookupDeliveryPin,
    initialLookup,
    failedLookup
  )
  // An action's state changes only in a transition.
  const [, startTransition] = useTransition()
  const [provider, setProvider] = useState<PaymentProvider>("razorpay")
  const [typedPin, setTypedPin] = useState(wholePin(openingPin))
  const pin = savedPin ?? typedPin
  const view = pinView<LookupRefusal>(lookup, pin, codBeforePin)
  const way: PaymentProvider =
    !online || (provider === "cod" && view.cod.offered) ? "cod" : "razorpay"

  /** Asks the backend about the bag's delivery to a PIN code, for a way to pay. */
  function ask(pincode: string, asked: PaymentProvider) {
    const data = new FormData()
    data.set("postal_code", pincode)
    data.set("provider", asked)
    startTransition(() => lookupAction(data))
  }

  return {
    view,
    way,
    /** The lookup of the PIN code typed, answered or not, which places the city and the state. */
    typedLookup: lookup?.pincode === typedPin ? lookup : null,
    typedPin,
    /** The PIN code the delivery is for. */
    pin,
    /** That PIN code while it waits for its first answer, or null. */
    checking: asking && pin !== "" && view.answer === null ? pin : null,
    type: (value: string) => setTypedPin(wholePin(value)),
    choose: setProvider,
    ask,
  }
}
