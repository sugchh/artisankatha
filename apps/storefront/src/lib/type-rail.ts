import { hasFilters, type ListingState } from "@artisankatha/shared"

// Which tiles the Shop by type rail shows in a row of a given width (DESIGN.md, Shop by type), as
// a pure function, so the rule is tested without a browser. The row never scrolls, and no script
// measures it: the server writes each tile once, with the fewest tiles its row must hold for the
// tile to show, and the row's container queries compare that with the row's own width
// (components/listing/type-rail.tsx).

/** The most types a row shows before All types. */
const TYPES_MAX = 12
/** The most tiles a row holds: the types, then All types. */
const ROW_MAX = TYPES_MAX + 1

/** One type of the rail, and the fewest tiles a row must hold for it to show. */
export type RailTile<Type> = Readonly<{ type: Type; from: number }>

/**
 * The rail's tiles for the stall's item types, most sold first, with the type the page marks, if
 * any: the types that some row shows, in the answer's order. A row that holds n tiles shows n - 1
 * types, then All types, so a type shows once the row holds the types ahead of it, itself and All
 * types. The marked type is ahead of every other, so a shopper always sees where they are: one
 * further along than the row reaches takes the last place before All types, since the types after it
 * don't show. A row as long as the list shows every type and no All types: with it, one type alone
 * would be left over, and that type takes its place.
 */
export function railTiles<Type extends Readonly<{ key: string }>>(
  types: readonly Type[],
  marked: string | null
): readonly RailTile<Type>[] {
  const ahead = types.toSorted((a, b) => Number(b.key === marked) - Number(a.key === marked))
  return types
    .map((type) => ({ type, from: Math.min(types.length, ahead.indexOf(type) + 2) }))
    .filter(({ from }) => from <= ROW_MAX)
}

/**
 * The item type whose tile the shop marks: the address's one type, when nothing else narrows the
 * shop. With two types, or a price, a craft or a batch beside it, the page is no one tile's.
 */
export function markedType(
  filters: Pick<ListingState, "type" | "price" | "craft" | "batch">
): string | null {
  const [type, ...others] = filters.type
  if (type === undefined || others.length > 0) return null
  return hasFilters({ ...filters, type: [] }) ? null : type
}
