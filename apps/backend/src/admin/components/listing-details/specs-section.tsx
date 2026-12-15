import { FACT_CAPS, type ListingValues, type Spec } from "@artisankatha/shared"
import { Input, Text } from "@medusajs/ui"

import { nameOf, offered, renamedSpec } from "../../lib/listing-form"
import { removeAt, replaceAt } from "../../lib/lists"
import { AddRow, Choice, RemoveRow, Section } from "./fields"

// The specs, in the facts form (ADR 0114): each one of the store's specs, its value and its unit, up
// to the shared cap of rows. A new row takes the first spec the piece doesn't have. A spec of the
// store's own brings its unit into a row that has none yet (ADR 0122).

export function SpecsSection({
  specs,
  values,
  saved,
  onChange,
}: {
  specs: readonly Spec[]
  /** The specs the store has. */
  values: ListingValues["spec"]
  /** The piece's specs as the form opened, whose retired ones stay in the list. */
  saved: readonly Spec[]
  onChange: (specs: Spec[]) => void
}) {
  const setSpec = (index: number, change: Partial<Spec>) =>
    onChange(replaceAt(specs, index, { ...specs[index], ...change }))
  const options = offered(
    values,
    saved.map((spec) => spec.key)
  )
  const nextKey = options.find((key) => !specs.some((spec) => spec.key === key)) ?? "length"

  return (
    <Section title="Specs">
      <Text size="small" leading="compact" className="text-ui-fg-subtle">
        The piece's page lists six facts at most: the material, the making method and the loom, then
        these specs in order.
      </Text>
      {specs.length > 0 ? (
        <div
          aria-hidden="true"
          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_4.5rem_auto] gap-x-2"
        >
          {["Spec", "Value", "Unit"].map((heading) => (
            <Text key={heading} size="xsmall" leading="compact" className="text-ui-fg-subtle">
              {heading}
            </Text>
          ))}
        </div>
      ) : null}
      {specs.map((spec, index) => (
        <div
          key={index}
          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_4.5rem_auto] items-center gap-x-2"
        >
          <Choice
            id={`ld-spec-${index}`}
            name={`spec-key-${index}`}
            aria-label={`Spec ${index + 1}`}
            value={spec.key}
            options={options}
            wordsOf={(key) => nameOf(values, key)}
            onChange={(key) => onChange(replaceAt(specs, index, renamedSpec(spec, key, values)))}
          />
          <Input
            name={`spec-value-${index}`}
            maxLength={FACT_CAPS.spec_value}
            aria-label={`Spec ${index + 1} value`}
            placeholder="550"
            value={spec.value}
            onChange={(event) => setSpec(index, { value: event.target.value })}
          />
          <Input
            name={`spec-unit-${index}`}
            maxLength={FACT_CAPS.unit}
            aria-label={`Spec ${index + 1} unit`}
            placeholder="cm"
            value={spec.unit ?? ""}
            onChange={(event) => setSpec(index, { unit: event.target.value })}
          />
          <RemoveRow
            label={`Remove spec ${index + 1}`}
            onClick={() => onChange(removeAt(specs, index))}
          />
        </div>
      ))}
      <AddRow
        full={specs.length >= FACT_CAPS.rows}
        onClick={() =>
          onChange([...specs, renamedSpec({ key: nextKey, value: "" }, nextKey, values)])
        }
      >
        Add a spec
      </AddRow>
    </Section>
  )
}
