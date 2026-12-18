/** One of a variant's option values with its option's title, in the order Medusa lists them. */
type VariantOptionValue = Readonly<{ title: string; value: string }>

/**
 * The chosen option a piece's page, its phone bar, a bag line, the drawer and the invoice name:
 * "Blouse piece: Not included", several options parted by commas; null for a piece of one variant.
 */
export function optionLine(
  piece: Readonly<{ variants: readonly unknown[] }>,
  variant: Readonly<{ options: readonly VariantOptionValue[] }>
): string | null {
  if (piece.variants.length < 2 || variant.options.length === 0) return null
  return variant.options.map((option) => `${option.title}: ${option.value}`).join(", ")
}
