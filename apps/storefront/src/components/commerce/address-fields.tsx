import { useLayoutEffect, useRef } from "react"

import { FieldError } from "@/components/ui/field-error"
import { TextField, type FieldSpec } from "@/components/ui/form-fields"
import { labelStyles, selectStyles } from "@/components/ui/input-styles"
import type { AddressFieldName, AddressValues } from "@/lib/addresses"

// The address's fields, inside a form's island: the names, then the PIN code, the city and the
// state, then the house, the street and a landmark, which may be left out.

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
  help: "6 digits.",
  width: "max-w-40",
}
const CITY: FieldSpec<"city"> = {
  name: "city",
  label: "City or district",
  autoComplete: "address-level2",
}
const STREET: readonly FieldSpec<AddressFieldName>[] = [
  { name: "address_1", label: "House, flat or building", autoComplete: "address-line1" },
  { name: "address_2", label: "Street, area or locality", autoComplete: "address-line2" },
  { name: "landmark", label: "Landmark", autoComplete: "off", optional: true },
]

export type AddressFieldsProps = Readonly<{
  /** The form's id: each field's id is `<id>-<name>`. */
  id: string
  values: AddressValues
  errors: Readonly<Partial<Record<AddressFieldName, string>>>
  states: readonly Readonly<{ code: string; name: string }>[]
  /** Says which fields the shopper changed, so the island can take their sentences away. */
  onEdit: (name: AddressFieldName) => void
  /** The fields keep what they hold, while checkout's Pay waits for its answer. */
  readOnly?: boolean
}>

export function AddressFields({
  id,
  values,
  errors,
  states,
  onEdit,
  readOnly = false,
}: AddressFieldsProps) {
  // A select has no read-only of its own, so a choice made while the fields are read-only goes
  // back to the state they turned read-only with.
  const select = useRef<HTMLSelectElement>(null)
  const stateAsSent = useRef<string | null>(null)
  useLayoutEffect(() => {
    stateAsSent.current = readOnly ? (select.current?.value ?? "") : null
  }, [readOnly])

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
      {field(PIN)}
      {field(CITY)}
      <div>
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
          aria-describedby={errors.province ? `${id}-province-error` : undefined}
          // A row of its own, so that a long name fits. A menu's words start 4 px in.
          className={`${selectStyles} mt-2 pl-3`}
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
      {STREET.map(field)}
    </>
  )
}
