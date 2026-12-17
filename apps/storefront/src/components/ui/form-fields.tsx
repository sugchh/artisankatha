import type { ChangeEvent, Ref } from "react"

import { FieldError } from "@/components/ui/field-error"
import { inputStyles, labelStyles } from "@/components/ui/input-styles"

// One field of a form (DESIGN.md, Inputs). The module imports no hook, so a server page draws it as
// well as an island.

export type FieldSpec<Name extends string = string> = Readonly<{
  name: Name
  label: string
  autoComplete: string
  help?: string
  optional?: boolean
  type?: "tel" | "text"
  inputMode?: "numeric" | "text"
  maxLength?: number
  /** A cell at the field's left, before the value: "+91" on the mobile number. */
  prefix?: string
  /** Digits, such as a PIN code, are set in 500 with the digits' tracking. */
  digits?: boolean
  /** A field narrower than its row: the PIN code. */
  width?: string
  /** The field's place in a row it shares, such as the PIN code's beside the city and the state. */
  cell?: string
}>

/** The ids that an aria-describedby names: those given, or none. */
export const idList = (...ids: readonly (string | false | undefined)[]) =>
  ids.filter(Boolean).join(" ") || undefined

type Props = Readonly<{
  spec: FieldSpec
  id: string
  value: string
  error: string | undefined
  /** It keeps what it holds, still sent and focusable, while its form waits for an answer. */
  readOnly?: boolean
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void
  /** The input, for an island that writes into it: the checkout's city, which a PIN code fills in. */
  inputRef?: Ref<HTMLInputElement>
  /** A line outside the field that describes it too: the city's and state's "filled in" line. */
  alsoDescribedBy?: string | undefined
  /** Takes the focus as the page loads: the field a page without a script refused (ADR 0136). */
  autoFocus?: boolean
}>

/** A field: its label above it, then the input, then its help and its error, which describe it. */
export function TextField({
  spec,
  id,
  value,
  error,
  readOnly,
  onChange,
  inputRef,
  alsoDescribedBy,
  autoFocus,
}: Props) {
  const describedBy = idList(spec.help && `${id}-help`, error && `${id}-error`, alsoDescribedBy)
  const classes = [
    spec.prefix ? `peer ${inputStyles} pl-20` : `${inputStyles} mt-2`,
    spec.digits ? "font-medium tracking-digits" : null,
    spec.width,
  ]
  const input = (
    <input
      ref={inputRef}
      id={id}
      name={spec.name}
      type={spec.type ?? "text"}
      inputMode={spec.inputMode}
      autoComplete={spec.autoComplete}
      maxLength={spec.maxLength}
      required={!spec.optional}
      defaultValue={value}
      readOnly={readOnly}
      autoFocus={autoFocus}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy}
      className={classes.filter(Boolean).join(" ")}
      onChange={onChange}
    />
  )
  return (
    <div className={spec.cell}>
      <label htmlFor={id} className={labelStyles}>
        {spec.label}
        {/* The space is the word's own, so the field's name says "Landmark Optional" and not one word. */}
        {spec.optional ? (
          <span className="text-small font-normal text-dust">{" Optional"}</span>
        ) : null}
      </label>
      {spec.prefix ? (
        // The cell sits inside the field's edge, after the input so that it takes the input's
        // invalid look, and it takes no pointer.
        <span className="relative mt-2 block">
          {input}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-[1.5px] left-[1.5px] flex items-center rounded-l-sm border-r border-sutli bg-khadi px-4 text-body font-medium text-kajal transition-[border-color,background-color] peer-aria-invalid:border-rani peer-aria-invalid:bg-rani-soft"
          >
            {spec.prefix}
          </span>
        </span>
      ) : (
        input
      )}
      {spec.help ? (
        <p id={`${id}-help`} className="mt-2 text-small text-dust">
          {spec.help}
        </p>
      ) : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  )
}
