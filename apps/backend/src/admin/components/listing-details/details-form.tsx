import {
  STOCK_NATURES,
  takesNoCashOrReturns,
  type ProductDetails,
  type ProductDetailsVariantDTO,
  type StockNature,
} from "@artisankatha/shared"
import { Button, Drawer, Heading, Input, Label, Select, Switch, Text } from "@medusajs/ui"
import { useEffect, useState, type FormEvent, type ReactNode } from "react"

import {
  PROBLEM_FIELDS,
  labelOf,
  problemsOf,
  type ListingForm,
  type Problems,
} from "../../lib/listing-form"
import { Field } from "../field"

// The facts form inside the Listing details widget's drawer (ADR 0113): the facts the table holds,
// then each variant's SKU. What the form holds is the owner's word (ADR 0112), so a fact has no
// source to pick and nothing to confirm. Before a save the form reads the shared schema and says
// beside a field what to fix; everything else the route answers. It tells the widget whether it
// holds changes, so closing it can ask first, as Admin's own drawers do.

/** The id of a fact's control, which the form also focuses when the fact has a problem. */
const idOf = (fact: keyof ProductDetails) => `ld-${fact}`

/** A number field's text as whole days: blank is not entered, and a part day rounds down. */
const wholeDays = (value: string): number | null =>
  value.trim() === "" ? null : Math.max(0, Math.floor(Number(value) || 0))

function Section({ title, children }: { title: string; children: ReactNode }) {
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

const LOCKED_NOTE = "ld-made-to-order"

/**
 * A switch with its label beside it. A locked switch shows off and can't change, and the note
 * under the switches says why.
 */
function Toggle({
  fact,
  label,
  checked,
  locked,
  onChange,
}: {
  fact: "cod_eligible" | "returnable"
  label: string
  checked: boolean
  locked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-center gap-x-2">
      <Switch
        id={idOf(fact)}
        name={fact}
        checked={!locked && checked}
        disabled={locked}
        onCheckedChange={onChange}
        aria-describedby={locked ? LOCKED_NOTE : undefined}
      />
      <Label
        htmlFor={idOf(fact)}
        size="small"
        className={locked ? "text-ui-fg-disabled" : undefined}
      >
        {label}
      </Label>
    </div>
  )
}

/** A number of days, whole and never below 0, with what to fix under it. */
function DaysField({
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

/** The SKU field of one variant, named by the variant when the piece has more than one. */
function SkuField({
  variant,
  named,
  value,
  onChange,
}: {
  variant: Pick<ProductDetailsVariantDTO, "id" | "title">
  named: boolean
  value: string
  onChange: (sku: string) => void
}) {
  const id = `ld-sku-${variant.id}`
  return (
    <Field id={id} label={named ? `SKU of ${variant.title}` : "SKU"}>
      {(aria) => (
        <Input
          id={id}
          name={`sku-${variant.id}`}
          maxLength={64}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          {...aria}
        />
      )}
    </Field>
  )
}

export function DetailsForm({
  initial,
  variants,
  saving,
  onSave,
  onChanged,
}: {
  initial: ListingForm
  variants: readonly Pick<ProductDetailsVariantDTO, "id" | "title">[]
  saving: boolean
  onSave: (form: ListingForm) => void
  /** Told whether the form holds anything that differs from what it opened with. */
  onChanged: (changed: boolean) => void
}) {
  const [form, setForm] = useState(initial)
  const [problems, setProblems] = useState<Problems>({})
  const { details } = form
  const [only, ...others] = variants
  const changed = JSON.stringify(form) !== JSON.stringify(initial)
  useEffect(() => onChanged(changed), [changed, onChanged])
  // The shared schema saves a piece made to order with no cash and no returns, whatever the form
  // sends, so the form shows both off and lets neither change.
  const locked = takesNoCashOrReturns(details)

  const setDetails = (change: Partial<ProductDetails>) => {
    setForm((current) => ({ ...current, details: { ...current.details, ...change } }))
    setProblems({})
  }

  const setSku = (variantId: string, sku: string) =>
    setForm((current) => ({ ...current, skus: { ...current.skus, [variantId]: sku } }))

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const found = problemsOf(details)
    setProblems(found)
    const first = PROBLEM_FIELDS.find((field) => found[field])
    if (first) {
      document.getElementById(idOf(first))?.focus()
      return
    }
    onSave(form)
  }

  return (
    <form noValidate onSubmit={save} className="flex flex-1 flex-col overflow-hidden">
      <Drawer.Header>
        <Drawer.Title asChild>
          <Heading>Edit listing details</Heading>
        </Drawer.Title>
      </Drawer.Header>
      <Drawer.Body className="flex flex-col gap-y-8 overflow-y-auto">
        <Section title="Stock and dispatch">
          <Field id={idOf("stock_nature")} label="Stock nature">
            {(aria) => (
              <Select
                name="stock_nature"
                value={details.stock_nature ?? ""}
                onValueChange={(value) => setDetails({ stock_nature: value as StockNature })}
              >
                <Select.Trigger id={idOf("stock_nature")} {...aria}>
                  <Select.Value placeholder="Choose" />
                </Select.Trigger>
                <Select.Content>
                  {STOCK_NATURES.map((nature) => (
                    <Select.Item key={nature} value={nature}>
                      {labelOf(nature)}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            )}
          </Field>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <DaysField
              fact="dispatch_days_min"
              label="Dispatch days, at least"
              value={details.dispatch_days_min}
              error={problems.dispatch_days_min}
              onChange={(dispatch_days_min) => setDetails({ dispatch_days_min })}
            />
            <DaysField
              fact="dispatch_days_max"
              label="Dispatch days, at most"
              value={details.dispatch_days_max}
              error={problems.dispatch_days_max}
              onChange={(dispatch_days_max) => setDetails({ dispatch_days_max })}
            />
          </div>
        </Section>

        <Section title="Cash on delivery and returns">
          <Toggle
            fact="cod_eligible"
            label="Cash on delivery"
            checked={details.cod_eligible}
            locked={locked}
            onChange={(cod_eligible) => setDetails({ cod_eligible })}
          />
          <Toggle
            fact="returnable"
            label="Returnable"
            checked={details.returnable}
            locked={locked}
            onChange={(returnable) => setDetails({ returnable })}
          />
          {locked ? (
            <Text id={LOCKED_NOTE} size="small" leading="compact" className="text-ui-fg-subtle">
              A piece made to order can't take cash on delivery or be returned.
            </Text>
          ) : null}
        </Section>

        {only && others.length === 0 ? (
          <SkuField
            variant={only}
            named={false}
            value={form.skus[only.id] ?? ""}
            onChange={(sku) => setSku(only.id, sku)}
          />
        ) : (
          <Section title="SKU">
            {variants.map((variant) => (
              <SkuField
                key={variant.id}
                variant={variant}
                named
                value={form.skus[variant.id] ?? ""}
                onChange={(sku) => setSku(variant.id, sku)}
              />
            ))}
          </Section>
        )}
      </Drawer.Body>
      <Drawer.Footer>
        <Drawer.Close asChild>
          <Button type="button" size="small" variant="secondary" disabled={saving}>
            Cancel
          </Button>
        </Drawer.Close>
        <Button type="submit" size="small" isLoading={saving}>
          Save
        </Button>
      </Drawer.Footer>
    </form>
  )
}
