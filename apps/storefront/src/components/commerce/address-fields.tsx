import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { FieldError } from "@/components/ui/field-error"
import { TextField, idList, type FieldSpec } from "@/components/ui/form-fields"
import { fittedSelectStyles, labelStyles } from "@/components/ui/input-styles"
import type { AddressFieldName, AddressValues } from "@/lib/addresses"

// The address's fields, inside a form's island: the names, then the PIN code, the city and the
// state, then the house, the street and a landmark, which may be left out. The PIN code's sixth
// digit is the island's to ask about. Its answer fills in the state and offers the district as the
// city, both still the shopper's to change, and the PIN code's help says so, after the answer's own
// line; not after a refusal, whose error stands under the field alone. Each new PIN code's
// answer replaces what an earlier one filled in, or clears it when the courier can't place the PIN
// code or its lookup gets no answer, and leaves a city or state the shopper typed or chose alone.
// While the island's press waits for its answer the fields keep what was sent, and an answer that
// lands meanwhile fills nothing.

// The PIN code takes a row of its own at every width, 160 px wide and 180 px from 768 px, and the
// city and the state share the row under it (DESIGN.md, City and state) while each has 9.5rem, and
// take a row each when they can't, as enlarged text needs. The state's select is as wide as the
// state chosen, so a long name takes the row it needs and reads whole, held to the row.
const PLACE_ROW = "flex flex-wrap gap-x-3 gap-y-5 md:gap-x-4"
const PIN_CELL = "min-w-0 max-w-full basis-full"
const PLACE_CELL = "min-w-0 grow basis-38"
const STATE_CELL = "max-w-full grow basis-38"
/** The PIN code's help once its answer filled in the city or the state, after the answer's own line. */
const FILLED = "City and state filled in from it."
/** The same, with no answer's line before it: the fields' own island. */
const FILLED_ALONE = "City and state filled in from your PIN code. Change them if they're wrong."

const NAMES: readonly FieldSpec<"first_name" | "last_name">[] = [
  { name: "first_name", label: "First name", autoComplete: "given-name" },
  { name: "last_name", label: "Last name", autoComplete: "family-name" },
]
const PIN: FieldSpec<"postal_code"> = {
  name: "postal_code",
  label: "PIN code",
  autoComplete: "postal-code",
  inputMode: "numeric",
  maxLength: 6,
  digits: true,
  help: "6 digits. The state and city fill in from it.",
  width: "max-w-40 md:max-w-45",
  cell: PIN_CELL,
}
const CITY: FieldSpec<"city"> = {
  name: "city",
  label: "City or district",
  autoComplete: "address-level2",
  cell: PLACE_CELL,
}
const STREET: readonly FieldSpec<AddressFieldName>[] = [
  { name: "address_1", label: "House, flat or building", autoComplete: "address-line1" },
  { name: "address_2", label: "Street, area or locality", autoComplete: "address-line2" },
  { name: "landmark", label: "Landmark", autoComplete: "off", optional: true },
]

/**
 * A whole PIN code as typed, whose sixth digit asks the island's lookup: the shared rule's
 * (isIndianPin), six digits that don't start with 0, which the lookup checks again. It is written
 * here because the shared file that holds the rule brings zod and every state's names into the
 * island's script.
 */
export const PIN_PATTERN = /^[1-9]\d{5}$/

/**
 * The last lookup of the PIN code typed: its answer, whose state and district fill the fields, or
 * a lookup that got no answer (no connection, the limit, a route that couldn't answer), which
 * places nothing.
 */
type PinLookup =
  | Readonly<{ ok: true; pincode: string; state_code: string | null; district: string | null }>
  | Readonly<{ ok: false; pincode: string }>

/** What a lookup with no answer places: nothing, as for a PIN code the courier can't place. */
const NOWHERE = { state_code: null, district: null } as const

/**
 * Puts an answer's value, or nothing where the answer has none, into a field the PIN code holds:
 * one left empty, one still holding what the last answer left there, or one already holding this
 * answer's. A field the shopper typed into or chose by hand keeps their words. Answers what the
 * field holds from the PIN code now, and whether this answer wrote it.
 */
function fillFromPin(
  field: HTMLInputElement | HTMLSelectElement,
  last: string,
  value: string
): Readonly<{ held: string; wrote: boolean }> {
  const before = field.value
  if (before !== "" && before !== last && before !== value) return { held: "", wrote: false }
  field.value = value
  return { held: field.value, wrote: field.value !== "" && field.value !== before }
}

export type AddressFieldsProps = Readonly<{
  /** The form's id: each field's id is `<id>-<name>`. */
  id: string
  values: AddressValues
  errors: Readonly<Partial<Record<AddressFieldName, string>>>
  states: readonly Readonly<{ code: string; name: string }>[]
  /** The last lookup of the PIN code typed, answered or not, or null while there is none for it. */
  lookup: PinLookup | null
  /** The PIN code as typed now. */
  pin: string
  /** The PIN code's own answer under its field: a served PIN code's line, in its help's place. */
  pinNote?: string | undefined
  /** A PIN code nobody serves, as its field's error. */
  pinError?: string | undefined
  /** Says which fields the shopper changed, so the island can take their sentences away. */
  onEdit: (...names: AddressFieldName[]) => void
  onPinChange: (value: string) => void
  /** Fields between the names and the PIN code: the mobile number, on an account address's form. */
  children?: ReactNode
  /** The fields keep what they hold, while checkout's Pay waits for its answer. */
  readOnly?: boolean
}>

export function AddressFields({
  id,
  values,
  errors,
  states,
  lookup,
  pin,
  pinNote,
  pinError,
  onEdit,
  onPinChange,
  children,
  readOnly = false,
}: AddressFieldsProps) {
  const select = useRef<HTMLSelectElement>(null)
  const city = useRef<HTMLInputElement>(null)
  // What the last lookup left in the state and the city, and its PIN code, so that a new PIN
  // code's answer may write over it or clear it, and never touch the shopper's own words.
  const filled = useRef<{ pincode: string | null; state: string; district: string }>({
    pincode: null,
    state: "",
    district: "",
  })
  // The PIN code whose answer last wrote the state or the city.
  const [filledFor, setFilledFor] = useState<string | null>(null)
  // A select has no read-only of its own, so a choice made while the fields are read-only goes
  // back to the state they turned read-only with.
  const stateAsSent = useRef<string | null>(null)
  useLayoutEffect(() => {
    stateAsSent.current = readOnly ? (select.current?.value ?? "") : null
  }, [readOnly])

  // A lookup fills the fields as it lands. One that lands while they are read-only, asked for
  // before the press, fills nothing, so they keep what was sent. A lookup of the PIN code that
  // filled them that gets no answer leaves them be.
  const fill = useEffectEvent((result: PinLookup) => {
    const state = select.current
    const district = city.current
    if (readOnly || !state || !district) return
    const last = filled.current
    if (!result.ok && result.pincode === last.pincode) return
    const place = result.ok ? result : NOWHERE
    const stateFill = fillFromPin(state, last.state, place.state_code ?? "")
    const cityFill = fillFromPin(district, last.district, place.district ?? "")
    filled.current = { pincode: result.pincode, state: stateFill.held, district: cityFill.held }
    // The line under the row says so only when this answer wrote one of them.
    if (stateFill.wrote || cityFill.wrote) setFilledFor(result.pincode)
  })
  // Once: React runs the effect again as Next shows a page that was left, and what the shopper typed over
  // the answer, or emptied, stays.
  const lastLookup = useRef<PinLookup | null>(null)
  useEffect(() => {
    const isNew = lookup !== lastLookup.current
    lastLookup.current = lookup
    if (lookup && isNew) fill(lookup)
  }, [lookup])

  // The help says what the answer filled in, unless the answer refused the PIN code.
  const filledFromPin = filledFor !== null && filledFor === pin && !pinError
  const pinHelp = filledFromPin
    ? pinNote
      ? `${pinNote} ${FILLED}`
      : FILLED_ALONE
    : (pinNote ?? PIN.help)
  const pinHelpId = `${id}-postal_code-help`
  const field = (spec: FieldSpec<AddressFieldName>) => (
    <TextField
      key={spec.name}
      spec={spec}
      id={`${id}-${spec.name}`}
      value={values[spec.name]}
      error={errors[spec.name]}
      readOnly={readOnly}
      onChange={() => onEdit(spec.name)}
    />
  )
  return (
    <>
      {/* Side by side while each has 9rem, as on Register, so enlarged text takes a row each. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
        {NAMES.map(field)}
      </div>
      {children}
      <div className={PLACE_ROW}>
        <TextField
          spec={{ ...PIN, help: pinHelp }}
          id={`${id}-postal_code`}
          value={values.postal_code}
          error={errors.postal_code ?? pinError}
          readOnly={readOnly}
          onChange={(event) => {
            const value = event.currentTarget.value
            // A whole PIN code fills the state and the city again, so their sentences go with its.
            onEdit(
              "postal_code",
              ...(PIN_PATTERN.test(value) ? (["city", "province"] as const) : [])
            )
            onPinChange(value)
          }}
        />
        <TextField
          spec={CITY}
          id={`${id}-city`}
          value={values.city}
          error={errors.city}
          readOnly={readOnly}
          inputRef={city}
          alsoDescribedBy={filledFromPin ? pinHelpId : undefined}
          onChange={() => onEdit("city")}
        />
        <div className={STATE_CELL}>
          <label htmlFor={`${id}-province`} className={labelStyles}>
            State
          </label>
          {/* Keyed on what it shows, since React's reset of a sent form brings back a select's first
              default, and a select whose default has changed would lose what was sent. */}
          <select
            key={`province-${values.province}`}
            ref={select}
            id={`${id}-province`}
            name="province"
            autoComplete="address-level1"
            required
            defaultValue={values.province}
            aria-invalid={errors.province ? true : undefined}
            aria-readonly={readOnly || undefined}
            aria-describedby={idList(
              errors.province && `${id}-province-error`,
              filledFromPin && pinHelpId
            )}
            // A menu's words start 4 px in.
            className={`${fittedSelectStyles} mt-2 pl-3`}
            onChange={(event) => {
              if (stateAsSent.current !== null) event.currentTarget.value = stateAsSent.current
              else onEdit("province")
            }}
          >
            <option value="">Choose state</option>
            {states.map((state) => (
              <option key={state.code} value={state.code}>
                {state.name}
              </option>
            ))}
          </select>
          {errors.province ? (
            <FieldError id={`${id}-province-error`}>{errors.province}</FieldError>
          ) : null}
        </div>
      </div>
      {STREET.map(field)}
    </>
  )
}
