import type { ProductDetailsVariantDTO, SkuSuggestion } from "@artisankatha/shared"
import { Input } from "@medusajs/ui"

import { Field } from "../field"

// One variant's SKU field in the facts form (ADR 0114), with the suggestion it holds under it.

/**
 * The SKU field of one variant, named by the variant when the piece has more than one. Under it,
 * the suggestion it holds, or what the store needs before it can suggest one.
 */
export function SkuField({
  variant,
  named,
  value,
  suggestion,
  onChange,
}: {
  variant: Pick<ProductDetailsVariantDTO, "id" | "title" | "sku">
  named: boolean
  value: string
  suggestion: SkuSuggestion | undefined
  onChange: (sku: string) => void
}) {
  const id = `ld-sku-${variant.id}`
  const hint = suggestion
    ? `Suggested: ${suggestion.sku}. Saving writes it.`
    : variant.sku
      ? undefined
      : "A SKU is suggested once the craft is saved and the item type has its SKU code."
  return (
    <Field id={id} label={named ? `SKU of ${variant.title}` : "SKU"} hint={hint}>
      {(aria) => (
        <Input
          id={id}
          name={`sku-${variant.id}`}
          // The facts route's cap on a SKU (contracts/product-details.ts).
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
