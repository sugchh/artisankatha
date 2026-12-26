"use client"

import Link from "next/link"
import { startTransition, useRef, useState } from "react"

import { AddressFields, PIN_PATTERN } from "@/components/commerce/address-fields"
import { SubmitButton } from "@/components/commerce/submit-button"
import { ActionFailure } from "@/components/feedback/action-failure"
import { ErrorSummary } from "@/components/feedback/error-summary"
import { buttonVariants, formButton } from "@/components/ui/button-variants"
import { Checkbox } from "@/components/ui/choice"
import { TextField, type FieldSpec } from "@/components/ui/form-fields"
import {
  useAnswerOfThisVisit,
  useFocusOnAnswer,
  useGuardedActionState,
  type GuardFailure,
} from "@/lib/action-state"
import {
  lookupAddressPin,
  saveAddress,
  type AddressFormState,
  type AddressPinState,
} from "@/lib/actions/addresses"
import { addressValuesOf, type AddressFieldName, type AddressValues } from "@/lib/addresses"
import type { DeliveryLookupAnswer } from "@/lib/checkout"
import { checkRow, formEnd } from "@/lib/layout"

// The form that adds or edits an address the account keeps (ADR 0136): the checkout's address
// fields (address-fields.tsx), with the address's mobile number under the names, then "Make this
// my default address" and Save address, with Cancel back to the Addresses page. Pressed, Save
// address reads "Saving" after the spinner, its width and place kept. Where the box would change
// nothing, the page says why in its place. The PIN code's answer fills in the state and the
// city and says under the PIN code whether a courier serves it; Edit opens with its saved PIN
// code's answer, read on the server. A refused save shows the list of what to fix, which takes the
// focus, and keeps every field; a field's sentence goes once the field is edited. A save that gets
// no answer keeps every field too, with the connection notice over Save address, which takes the
// focus.

// Every field's id starts with the form's.
const FORM = "address"

/** The mobile number: "+91" in a khadi cell of its own, then the ten digits. */
const PHONE: FieldSpec<"phone"> = {
  name: "phone",
  label: "Mobile number",
  autoComplete: "tel-national",
  type: "tel",
  inputMode: "numeric",
  prefix: "+91",
  digits: true,
  help: "10 digits. For the courier, if they need to reach you.",
}

/**
 * The fields in the form's order, which the list of what to fix follows: the number under the
 * names.
 */
const FORM_ORDER = [
  "first_name",
  "last_name",
  "phone",
  "postal_code",
  "city",
  "province",
  "address_1",
  "address_2",
  "landmark",
] as const satisfies readonly AddressFieldName[]

const NONE: ReadonlySet<AddressFieldName> = new Set()

/** A save that got no answer, or a page left open across a deploy: every field kept. */
const failedSave = (formData: FormData, failure: GuardFailure): AddressFormState => ({
  ok: false,
  ...failure,
  fields: {
    ...addressValuesOf(formData),
    make_default: String(formData.get("make_default") ?? ""),
  },
})

/**
 * A PIN code's lookup that got no answer, or a page left open across a deploy, for its PIN code.
 */
const failedLookup = (formData: FormData, failure: GuardFailure): AddressPinState => ({
  ok: false,
  ...failure,
  pincode: String(formData.get("postal_code") ?? ""),
})

export type AddressFormProps = Readonly<{
  /** The id of the page's heading, which names the form. */
  labelledBy: string
  /** The address edited, or null for a new one. */
  addressId: string | null
  defaults: AddressValues
  /**
   * The saved PIN code's answer, read as the page rendered, or null for a new address or a read
   * that failed.
   */
  initialLookup: DeliveryLookupAnswer | null
  states: readonly Readonly<{ code: string; name: string }>[]
  /** Why there is no default box, from the server, or null to offer it. */
  defaultNote: string | null
  cancelHref: string
}>

export function AddressForm(props: AddressFormProps) {
  const summary = useRef<HTMLDivElement>(null)
  const [saved, saveAction, saving] = useGuardedActionState(saveAddress, null, failedSave)
  const answer = useAnswerOfThisVisit(saved)
  const [lookup, lookupAction] = useGuardedActionState(
    lookupAddressPin,
    props.initialLookup,
    failedLookup
  )
  const [pin, setPin] = useState(props.defaults.postal_code)
  // The fields changed since the last answer: their sentences go, and the list goes with the first.
  const [editedSince, setEditedSince] = useState<{
    answer: AddressFormState
    names: ReadonlySet<AddressFieldName>
  }>({ answer: null, names: NONE })
  const edited = editedSince.answer === answer ? editedSince.names : NONE
  const markEdited = (...changed: readonly AddressFieldName[]) =>
    setEditedSince((previous) => {
      const names = previous.answer === answer ? previous.names : NONE
      if (changed.every((name) => names.has(name))) return previous
      return { answer, names: new Set([...names, ...changed]) }
    })

  // What was typed outlives the visit, where the answer's words don't: Next shows a page that was left again,
  // and React writes a default that has changed into its fields.
  const fields = saved?.fields ?? props.defaults
  const problems = FORM_ORDER.flatMap((name) => {
    const message = answer?.errors?.[name]
    return message && !edited.has(name) ? [[name, message] as const] : []
  })
  const errors: Partial<Record<AddressFieldName, string>> = Object.fromEntries(problems)
  const listed = answer && problems.length > 0 && edited.size === 0 ? answer : null
  // A refusal with no field to mark says so over Save address.
  const failure = answer && !answer.errors ? answer : null
  // The lookup speaks for the PIN code typed now, never for one the shopper has moved on from.
  const pinLookup = lookup?.pincode === pin ? lookup : null
  useFocusOnAnswer(summary, listed)

  /** A whole PIN code asks the server for its state and district, which fill their fields. */
  function onPinChange(value: string) {
    setPin(value)
    if (!PIN_PATTERN.test(value)) return
    const data = new FormData()
    data.set("postal_code", value)
    // An action's state changes only in a transition.
    startTransition(() => lookupAction(data))
  }

  return (
    <form
      action={saveAction}
      // The server says what is wrong with each field, in the store's words.
      noValidate
      aria-labelledby={props.labelledBy}
      className="flex max-w-measure flex-col"
    >
      {props.addressId ? <input type="hidden" name="address_id" value={props.addressId} /> : null}
      {listed ? (
        <div className="mb-6">
          <ErrorSummary
            id={FORM}
            heading={listed.message}
            problems={problems}
            summaryRef={summary}
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-5">
        <AddressFields
          id={FORM}
          values={fields}
          errors={errors}
          states={props.states}
          lookup={pinLookup}
          pin={pin}
          pinNote={pinLookup?.ok ? pinLookup.delivery.note : undefined}
          onEdit={markEdited}
          onPinChange={onPinChange}
        >
          <TextField
            spec={PHONE}
            id={`${FORM}-phone`}
            value={fields.phone}
            error={errors.phone}
            onChange={() => markEdited("phone")}
          />
        </AddressFields>
      </div>
      {props.defaultNote ? (
        <p className="mt-6 text-body text-dust">{props.defaultNote}</p>
      ) : (
        <label className={`mt-6 ${checkRow} has-checked:font-bold`}>
          {/* Its default is the last answer's, as each field's is: React resets the form as an answer
              lands, and a refused save keeps the box as the shopper left it. */}
          <Checkbox name="make_default" defaultChecked={saved?.fields.make_default === "on"} />
          Make this my default address
        </label>
      )}
      {/* Only the failure takes room: the hidden line said while it saves moves nothing. */}
      <div role="status" aria-atomic="true">
        {saving ? <p className="sr-only">Saving the address</p> : null}
        {failure ? (
          <div className="mt-6">
            <ActionFailure failure={failure} />
          </div>
        ) : null}
      </div>
      <div className={`mt-8 ${formEnd}`}>
        <SubmitButton waiting="Saving" className={formButton("primary", "lg")}>
          Save address
        </SubmitButton>
        <Link href={props.cancelHref} className={buttonVariants({ variant: "link" })}>
          Cancel
        </Link>
      </div>
    </form>
  )
}
