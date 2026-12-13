import { suggestSkus, type SkuSuggestion } from "@artisankatha/shared"
import type { RemoteQueryFunction } from "@medusajs/framework/types"

// The next free SKU, for Admin's facts form and the seed: the shared rule numbers on from the live
// SKUs with the piece's prefix, which this module reads.

type Query = Omit<RemoteQueryFunction, symbol>

/**
 * A SKU for each variant that needs one, numbered past every live SKU with the prefix: the form's
 * suggestion, which the seed also gives each piece it makes.
 */
export async function suggestVariantSkus(
  query: Query,
  prefix: string,
  variants: readonly Readonly<{ id: string; sku: string | null }>[]
): Promise<SkuSuggestion[]> {
  return suggestSkus(prefix, variants, await skusWithPrefix(query, prefix))
}

/**
 * Every live variant SKU that starts with the prefix, whatever piece holds it: the numbers the
 * suggestion goes past. A deleted variant's SKU is left out, as Medusa's unique index leaves it
 * out. The prefix is capitals and a hyphen, so it holds no LIKE wildcard.
 */
async function skusWithPrefix(query: Query, prefix: string): Promise<string[]> {
  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: ["sku"],
    filters: { sku: { $like: `${prefix}-%` } },
  })
  return variants.flatMap((variant) => (variant.sku ? [variant.sku] : []))
}
