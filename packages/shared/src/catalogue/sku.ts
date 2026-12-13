// The SKU rule: <CRAFT>-<TYPE>-<NNN>, the craft's SKU code, the item type's SKU code and a number
// of three digits, as in PATT-FAN-007. There is no sequence table: the next free SKU is one past
// the highest SKU that already has the piece's prefix, so a suggestion never repeats a SKU the
// operator typed, and Medusa's own unique index on a variant's SKU refuses a clash.

import { TYPE_SKU_CODE } from "../metadata"
import { CRAFT_SKU_CODE, craftByHandle } from "../vocab/crafts"

/** A pattern without its ^ and $, so its segments join into one pattern. */
const withoutAnchors = (pattern: RegExp) => pattern.source.replace(/^\^|\$$/g, "")

// The craft code and the item type code are defined where they are entered (the craft list, the
// type's metadata), so widening either widens the SKU.
const SKU_PATTERN = new RegExp(
  `^${withoutAnchors(CRAFT_SKU_CODE)}-${withoutAnchors(TYPE_SKU_CODE)}-\\d{3}$`
)

const LAST_NUMBER = 999

/** A SKU offered for one variant of a piece. */
export type SkuSuggestion = Readonly<{ variant_id: string; sku: string }>

export type SkuProblem = "sku_missing" | "sku_malformed" | "sku_prefix_mismatch"

/** The <CRAFT>-<TYPE> prefix of a craft and an item type's code, or null while either is unknown. */
export function skuPrefix(craftKey: string | null, typeSkuCode: string | null): string | null {
  const craft = craftKey === null ? undefined : craftByHandle(craftKey)
  return craft && typeSkuCode ? `${craft.sku_code}-${typeSkuCode}` : null
}

/**
 * Why a SKU breaks the rule, or null when it keeps it. With no prefix (the craft or the item
 * type's code isn't known yet) only the pattern is checked: the gate names what is missing.
 */
export function skuProblem(sku: string | null, prefix: string | null): SkuProblem | null {
  if (!sku) return "sku_missing"
  if (!SKU_PATTERN.test(sku)) return "sku_malformed"
  if (prefix !== null && !sku.startsWith(`${prefix}-`)) return "sku_prefix_mismatch"
  return null
}

/** The number of a SKU that keeps the rule with this prefix, else null. */
function numberOf(sku: string, prefix: string): number | null {
  return skuProblem(sku, prefix) === null ? Number(sku.slice(prefix.length + 1)) : null
}

/**
 * A SKU for each variant that needs one, numbered on from the highest SKU of `taken` with the
 * prefix (001 when none has it), so each variant gets its own number. Nothing past 999.
 */
export function suggestSkus(
  prefix: string,
  variants: readonly Readonly<{ id: string; sku: string | null }>[],
  taken: readonly string[]
): SkuSuggestion[] {
  let highest = 0
  for (const sku of taken) highest = Math.max(highest, numberOf(sku, prefix) ?? 0)
  const suggestions: SkuSuggestion[] = []
  for (const variant of variants) {
    if (skuProblem(variant.sku, prefix) === null) continue
    highest += 1
    if (highest > LAST_NUMBER) break
    suggestions.push({
      variant_id: variant.id,
      sku: `${prefix}-${String(highest).padStart(3, "0")}`,
    })
  }
  return suggestions
}
