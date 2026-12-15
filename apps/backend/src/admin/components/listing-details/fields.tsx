import { FACT_CAPS, type ProductDetails } from "@artisankatha/shared"
import { Plus, Trash } from "@medusajs/icons"
import {
  Button,
  Checkbox,
  IconButton,
  Input,
  Label,
  Select,
  Switch,
  Text,
  Textarea,
} from "@medusajs/ui"
import type { ChangeEvent, ReactNode } from "react"

import { labelOf } from "../../lib/listing-form"
import { Field } from "../field"

// The facts form's small parts (ADR 0113): a section, a choice from one of the store's lists, a
// checkbox, a switch, a number of days, and the buttons that add and remove a list's rows. Each
// draws with Medusa's UI kit as Admin's own forms do.

/** The id of a fact's control, which the form also focuses when the fact has a problem. */
export const idOf = (fact: keyof ProductDetails) => `ld-${fact}`

/** A number field's text as whole days: blank is not entered, and a part day rounds down. */
const wholeDays = (value: string): number | null =>
  value.trim() === "" ? null : Math.max(0, Math.floor(Number(value) || 0))

/** A quantity field's text as how many: 1 to the shared cap, whole. */
export const howMany = (value: string): number =>
  Math.min(FACT_CAPS.quantity, Math.max(1, Math.floor(Number(value) || 1)))

/** A group of fields under its title. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-y-4">
      <legend className="mb-4">
        <Text size="small" leading="compact" weight="plus">
          {title}
        </Text>
      </legend>
      {children}
    </fieldset>
  )
}

/**
 * A choice from one of the store's lists, as Admin's own selects show it: each option is its key in
 * words, or the words `wordsOf` gives it.
 */
export function Choice<T extends string>({
  id,
  name,
  value,
  options,
  wordsOf = labelOf,
  onChange,
  ...aria
}: {
  id: string
  name: string
  value: T | null
  options: readonly T[]
  wordsOf?: (option: T) => string
  onChange: (value: T) => void
  "aria-label"?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean
}) {
  return (
    <Select name={name} value={value ?? ""} onValueChange={(next) => onChange(next as T)}>
      <Select.Trigger id={id} {...aria}>
        <Select.Value placeholder="Choose" />
      </Select.Trigger>
      <Select.Content>
        {options.map((option) => (
          <Select.Item key={option} value={option}>
            {wordsOf(option)}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  )
}

/** A labelled choice from one of the store's lists: the one field every such fact takes. */
export function ChoiceField<T extends string>({
  id,
  label,
  hint,
  ...choice
}: {
  id: string
  label: string
  hint?: string
  name: string
  value: T | null
  options: readonly T[]
  wordsOf?: (option: T) => string
  onChange: (value: T) => void
}) {
  return (
    <Field id={id} label={label} hint={hint}>
      {(aria) => <Choice id={id} {...choice} {...aria} />}
    </Field>
  )
}

/** A checkbox with its label beside it. */
export function Check({
  id,
  label,
  checked,
  onChange,
}: {
  id: string
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-center gap-x-2">
      <Checkbox
        id={id}
        name={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
      />
      <Label htmlFor={id} size="small" className="min-w-0 break-words">
        {label}
      </Label>
    </div>
  )
}

/** The id of the note that says why the cash and returns switches are locked. */
export const LOCKED_NOTE = "ld-made-to-order"

/**
 * A switch with its label beside it. A locked switch shows off and can't change, and the note
 * under the switches says why.
 */
export function Toggle({
  id,
  label,
  checked,
  locked = false,
  onChange,
}: {
  id: string
  label: string
  checked: boolean
  locked?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-center gap-x-2">
      <Switch
        id={id}
        name={id}
        checked={!locked && checked}
        disabled={locked}
        onCheckedChange={onChange}
        aria-describedby={locked ? LOCKED_NOTE : undefined}
      />
      <Label htmlFor={id} size="small" className={locked ? "text-ui-fg-disabled" : undefined}>
        {label}
      </Label>
    </div>
  )
}

/** A number of days, whole and never below 0, with what to fix under it. */
export function DaysField({
  fact,
  label,
  value,
  error,
  onChange,
}: {
  fact: "dispatch_days_min" | "dispatch_days_max"
  label: string
  value: number | null
  error: string | undefined
  onChange: (days: number | null) => void
}) {
  return (
    <Field id={idOf(fact)} label={label} error={error}>
      {(aria) => (
        <Input
          id={idOf(fact)}
          name={fact}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={value ?? ""}
          onChange={(event) => onChange(wholeDays(event.target.value))}
          {...aria}
        />
      )}
    </Field>
  )
}

/** The operator's own words, up to the fact's cap: one line, or as many as they take. */
export function TextField({
  fact,
  label,
  hint,
  value,
  lines = "one",
  onChange,
}: {
  fact: "district" | "cluster" | "assorted_note" | "care_text"
  label: string
  hint?: string
  value: string | null
  lines?: "one" | "many"
  onChange: (text: string) => void
}) {
  const Control = lines === "one" ? Input : Textarea
  return (
    <Field id={idOf(fact)} label={label} hint={hint}>
      {(aria) => (
        <Control
          id={idOf(fact)}
          name={fact}
          maxLength={FACT_CAPS[fact]}
          value={value ?? ""}
          onChange={(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            onChange(event.target.value)
          }
          {...aria}
        />
      )}
    </Field>
  )
}

/** A button that removes one row of a list. */
export function RemoveRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <IconButton
      type="button"
      size="small"
      variant="transparent"
      aria-label={label}
      onClick={onClick}
    >
      <Trash />
    </IconButton>
  )
}

/** A button that adds a row to a list, until the list is full. */
export function AddRow({
  children,
  full,
  onClick,
}: {
  children: ReactNode
  full: boolean
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      size="small"
      variant="secondary"
      className="self-start"
      disabled={full}
      onClick={onClick}
    >
      <Plus />
      {children}
    </Button>
  )
}
