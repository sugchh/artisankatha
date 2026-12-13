import { FACT_CAPS, SPEC_KEYS, type Spec } from "@artisankatha/shared"
import { Input, Text } from "@medusajs/ui"

import { removeAt, replaceAt } from "../../lib/lists"
import { AddRow, Choice, RemoveRow, Section } from "./fields"

// The specs, in the facts form (ADR 0114): each a key from the store's list, its value and its
// unit, up to the shared cap of rows. A new row takes the first key the piece has no spec for.

export function SpecsSection({
  specs,
  onChange,
}: {
  specs: readonly Spec[]
  onChange: (specs: Spec[]) => void
}) {
  const setSpec = (index: number, change: Partial<Spec>) =>
    onChange(replaceAt(specs, index, { ...specs[index], ...change }))
  const nextKey = SPEC_KEYS.find((key) => !specs.some((spec) => spec.key === key)) ?? "length"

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
            options={SPEC_KEYS}
            onChange={(key) => setSpec(index, { key })}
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
        onClick={() => onChange([...specs, { key: nextKey, value: "" }])}
      >
        Add a spec
      </AddRow>
    </Section>
  )
}
