import { FACT_CAPS, type WhatsIncluded } from "@artisankatha/shared"
import { Input } from "@medusajs/ui"

import { removeAt, replaceAt } from "../../lib/lists"
import { AddRow, RemoveRow, Section, howMany } from "./fields"

// What's included, in the facts form (ADR 0114): each item with how many and an optional note,
// then what isn't included, each list up to the shared cap of rows.

type Item = WhatsIncluded["items"][number]

export function WhatsIncludedSection({
  included,
  onChange,
}: {
  included: WhatsIncluded
  onChange: (included: WhatsIncluded) => void
}) {
  const { items, excludes } = included
  const setItems = (next: Item[]) => onChange({ items: next, excludes })
  const setExcludes = (next: string[]) => onChange({ items, excludes: next })
  const setItem = (index: number, change: Partial<Item>) =>
    setItems(replaceAt(items, index, { ...items[index], ...change }))

  return (
    <Section title="What's included">
      {items.map((row, index) => (
        <div key={index} className="flex flex-col gap-y-2">
          <div className="flex items-center gap-x-2">
            <Input
              name={`included-quantity-${index}`}
              type="number"
              inputMode="numeric"
              min={1}
              max={FACT_CAPS.quantity}
              className="w-20 shrink-0"
              aria-label={`Quantity of item ${index + 1}`}
              value={row.quantity}
              onChange={(event) => setItem(index, { quantity: howMany(event.target.value) })}
            />
            <Input
              name={`included-item-${index}`}
              maxLength={FACT_CAPS.item}
              aria-label={`Item ${index + 1}`}
              placeholder="Item, such as hand fan"
              value={row.item}
              onChange={(event) => setItem(index, { item: event.target.value })}
            />
            <RemoveRow
              label={`Remove item ${index + 1}`}
              onClick={() => setItems(removeAt(items, index))}
            />
          </div>
          <Input
            name={`included-note-${index}`}
            maxLength={FACT_CAPS.note}
            aria-label={`Note on item ${index + 1}`}
            placeholder="Note, if the item needs one"
            value={row.note ?? ""}
            onChange={(event) => setItem(index, { note: event.target.value })}
          />
        </div>
      ))}
      <AddRow
        full={items.length >= FACT_CAPS.rows}
        onClick={() => setItems([...items, { quantity: 1, item: "" }])}
      >
        Add an item
      </AddRow>
      {excludes.map((exclude, index) => (
        <div key={index} className="flex items-center gap-x-2">
          <Input
            name={`excluded-${index}`}
            maxLength={FACT_CAPS.item}
            aria-label={`Not included ${index + 1}`}
            placeholder="Not included, such as stand"
            value={exclude}
            onChange={(event) => setExcludes(replaceAt(excludes, index, event.target.value))}
          />
          <RemoveRow
            label={`Remove not included ${index + 1}`}
            onClick={() => setExcludes(removeAt(excludes, index))}
          />
        </div>
      ))}
      <AddRow
        full={excludes.length >= FACT_CAPS.rows}
        onClick={() => setExcludes([...excludes, ""])}
      >
        Add something not included
      </AddRow>
    </Section>
  )
}
