import { listingSearch, type CatalogTypeFacetValueDTO } from "@artisankatha/shared"
import Link from "next/link"

import { CRUMBS } from "@/components/layout/navigation"
import { Photograph, type PhotoFetch } from "@/components/piece/photograph"

// A tile of Shop by type (DESIGN.md, Shop by type), the same in the rail and in its sheet: a 4:5
// photograph 56 px wide, 64 px from 768 px, and 8 px under it a name in Small, centred, with room
// for two lines.
// The whole tile is the target, and its name underlines under the pointer.
//
// The tile of the page shown carries aria-current="page", and its mark hangs on that attribute
// alone, as the navigation's does (ADR 0056): the name at 700, and a 2 px kajal ring round the
// photograph, 3 px out. The ring is inside the photograph's box and is a border, so marking
// a tile moves nothing, and forced colours still draw it.

/**
 * The tile: a link, or the rail's All types button. It reaches 4 px past its item on every side, so
 * the focus ring stands clear of the ring of a marked photograph, and goes round both at the
 * 20 px corner.
 */
export const TILE =
  "group/tile -m-1 flex w-[calc(100%+0.5rem)] cursor-pointer flex-col items-center gap-2 rounded-tile p-1 text-center text-small text-kajal no-underline"
/**
 * The box at its head, 4:5 as every piece's photograph is (ADR 0183). Its height is written out: in
 * the tile's column a box with an aspect ratio alone grows to a taller photograph once that loads.
 */
export const TILE_PHOTO = "h-17.5 w-14 shrink-0 rounded-md md:h-20 md:w-16"
/**
 * The name under it, as wide as the whole target, 80 px on a phone, which holds a word of eleven
 * letters or so. A wider word breaks inside it.
 */
export const TILE_NAME =
  "-mx-1 min-h-10 w-[calc(100%+0.5rem)] wrap-anywhere group-hover/tile:underline"

const MARKABLE_PHOTO = `${TILE_PHOTO} block border-kajal group-aria-[current=page]/tile:border-2 group-aria-[current=page]/tile:p-0.75`
const MARKABLE_NAME = `${TILE_NAME} font-medium group-aria-[current=page]/tile:font-bold`

/** An item type as a tile draws it: the catalogue's own value. */
export type TileType = Pick<CatalogTypeFacetValueDTO, "key" | "label" | "images">

/**
 * One item type: its newest piece's photograph and its name, as a link to the shop listing the
 * type, at the address the filter panel writes. The photograph is asked for at 64 px with no
 * `sizes`, so the browser picks one of two files, 64 or 128 px wide, and the rail and the sheet
 * ask for the same ones.
 */
export function TypeTile({
  type,
  marked,
  fetch,
}: {
  type: TileType
  /** Whether the page shown is this type's. */
  marked: boolean
  fetch: PhotoFetch
}) {
  return (
    <Link
      href={{ pathname: CRUMBS.shop.path, search: listingSearch({ type: [type.key] }) }}
      aria-current={marked ? "page" : undefined}
      className={TILE}
    >
      <span className={MARKABLE_PHOTO}>
        <Photograph src={type.images[0]?.url ?? null} width={64} fetch={fetch} look="tile" />
      </span>
      <span className={MARKABLE_NAME}>{type.label}</span>
    </Link>
  )
}
