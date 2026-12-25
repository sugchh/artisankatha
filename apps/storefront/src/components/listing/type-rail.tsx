import { LayoutGridIcon } from "lucide-react"
import type { CSSProperties } from "react"

import { AllTypesControl } from "@/components/listing/all-types-control"
import {
  TILE,
  TILE_NAME,
  TILE_PHOTO,
  TypeTile,
  type TileType,
} from "@/components/listing/type-tile"
import { pageContainer } from "@/lib/layout"
import { railTiles } from "@/lib/type-rail"
import { cn } from "@/lib/utils"

// The Shop by type rail (DESIGN.md, Shop by type): under the header of the home, the shop, each
// kind of piece and the search page, the item types with pieces for sale, most sold first, in one
// row that never scrolls. A row shows as many types as fit, then All types, which opens every type
// A to Z. lib/type-rail.ts says how many tiles the row must hold for each tile to show, and the
// classes below ask the row: the navigation is a container, and each tile is hidden until the
// container is as wide as that many tiles. So the server writes one row for every screen, and no
// script measures it. A hidden tile's photograph waits, and a photograph that waits in a hidden box
// is never fetched.
//
// An item is wider than its photograph, so that a name keeps its words whole. The first and the last
// hang half the difference past the row's ends, so the first photograph starts on the content's left
// edge and the last one ends on its right edge. The sizes and the widths are in rem, so with the
// text enlarged a row holds fewer, wider tiles.

/**
 * The classes that show a tile, or hide it, from the width at which a row holds n tiles. An item is
 * 72 px wide and 8 px from the next, and the two ends hang 8 px out: n tiles need 80n - 24 px,
 * which is 5n - 1.5 rem. From 768 px it is 88 px, 16 px apart and 12 px out: 104n - 40 px, 6.5n -
 * 2.5 rem. Written out whole, since Tailwind makes a class only for a name it reads in the source.
 * Below 768 px no row is as wide as ten tiles. The longest row holds thirteen (lib/type-rail.ts),
 * so a longer list has no row without All types.
 */
const FROM: Readonly<Record<number, Readonly<{ show: string; hide: string }>>> = {
  2: {
    show: "max-md:@min-[8.5rem]:block md:@min-[10.5rem]:block",
    hide: "max-md:@min-[8.5rem]:hidden md:@min-[10.5rem]:hidden",
  },
  3: {
    show: "max-md:@min-[13.5rem]:block md:@min-[17rem]:block",
    hide: "max-md:@min-[13.5rem]:hidden md:@min-[17rem]:hidden",
  },
  4: {
    show: "max-md:@min-[18.5rem]:block md:@min-[23.5rem]:block",
    hide: "max-md:@min-[18.5rem]:hidden md:@min-[23.5rem]:hidden",
  },
  5: {
    show: "max-md:@min-[23.5rem]:block md:@min-[30rem]:block",
    hide: "max-md:@min-[23.5rem]:hidden md:@min-[30rem]:hidden",
  },
  6: {
    show: "max-md:@min-[28.5rem]:block md:@min-[36.5rem]:block",
    hide: "max-md:@min-[28.5rem]:hidden md:@min-[36.5rem]:hidden",
  },
  7: {
    show: "max-md:@min-[33.5rem]:block md:@min-[43rem]:block",
    hide: "max-md:@min-[33.5rem]:hidden md:@min-[43rem]:hidden",
  },
  8: {
    show: "max-md:@min-[38.5rem]:block md:@min-[49.5rem]:block",
    hide: "max-md:@min-[38.5rem]:hidden md:@min-[49.5rem]:hidden",
  },
  9: {
    show: "max-md:@min-[43.5rem]:block md:@min-[56rem]:block",
    hide: "max-md:@min-[43.5rem]:hidden md:@min-[56rem]:hidden",
  },
  10: { show: "md:@min-[62.5rem]:block", hide: "md:@min-[62.5rem]:hidden" },
  11: { show: "md:@min-[69rem]:block", hide: "md:@min-[69rem]:hidden" },
  12: { show: "md:@min-[75.5rem]:block", hide: "md:@min-[75.5rem]:hidden" },
  13: { show: "md:@min-[82rem]:block", hide: "md:@min-[82rem]:hidden" },
}

// The row's columns are as many as fit, whatever they hold, and the space left over goes into the
// gaps. So a full row ends on the content's right edge, and a tile stands where it will stay from the
// moment its HTML arrives, even when the browser paints the page before the rest of the row has come.
// A row with room for every type and one tile more stops growing a little short of that, rather than
// scatter a few types across a wide screen: --types is how many there are. Its 4 px of padding is the
// reach of the first and the last tile (type-tile.tsx).
const ROW =
  "-mx-3 grid max-w-[calc(var(--types)*5rem+4.9rem)] grid-cols-[repeat(auto-fill,4.5rem)] items-start justify-between gap-x-2 px-1 md:-mx-4 md:max-w-[calc(var(--types)*6.5rem+5.9rem)] md:grid-cols-[repeat(auto-fill,5.5rem)] md:gap-x-4"

// The sheet's list: the rail's own columns, so its first photograph starts on the title's line and a
// full row's last one ends on the content's right edge. The gap takes the width four tiles leave on a
// phone, or seven in the dialog (DESIGN.md), a hair less so that they always fit, and no more tiles
// do. With the text enlarged the gap stops at 8 px, and fewer, wider tiles stand in a row.
const SHEET_LIST =
  "-mx-2 grid grid-cols-[repeat(auto-fill,4.5rem)] justify-between gap-x-[max(0.5rem,calc((100%-18.1rem)/3))] gap-y-6 md:-mx-3 md:grid-cols-[repeat(auto-fill,5.5rem)] md:gap-x-[max(0.5rem,calc((100%-38.6rem)/6))]"

/**
 * A phone's row holds three tiles or more: two types and All types. The types that such a row always
 * shows load their photographs at once, at low priority, and the rest wait.
 */
const EVERY_ROW = 3

const A_TO_Z = new Intl.Collator("en-IN")

export function TypeRail({
  types,
  marked,
  className,
}: {
  /** The stall's item types with pieces for sale, in the catalogue's order, most sold first. */
  types: readonly TileType[]
  /** The type whose page this is, or null when the page is no one type's. */
  marked: string | null
  className?: string
}) {
  const tiles = railTiles(types, marked)
  if (tiles.length === 0) return null
  const row: CSSProperties & Record<"--types", number> = { "--types": types.length }
  return (
    <nav aria-label="Shop by type" className={cn(pageContainer, "@container pt-6 pb-2", className)}>
      <ul style={row} className={ROW}>
        {tiles.map(({ type, from }) => (
          <li key={type.key} className={cn(from > 1 && "hidden", FROM[from]?.show)}>
            <TypeTile
              type={type}
              marked={type.key === marked}
              fetch={from <= EVERY_ROW ? "low" : "hidden"}
            />
          </li>
        ))}
        {types.length > 1 ? (
          // It goes once the row holds every type. It opens nothing without a script, so it hides
          // there too, and leaves its place empty.
          <li className={cn("noscript:hidden", FROM[types.length]?.hide)}>
            <AllTypesControl
              className={TILE}
              label={
                <>
                  <span
                    className={`${TILE_PHOTO} flex items-center justify-center border border-transparent bg-khadi`}
                  >
                    <LayoutGridIcon size={24} className="size-6 md:size-7" focusable="false" />
                  </span>
                  <span className={`${TILE_NAME} font-bold`}>All types</span>
                </>
              }
            >
              <ul className={SHEET_LIST}>
                {types
                  .toSorted((one, other) => A_TO_Z.compare(one.label, other.label))
                  .map((type) => (
                    <li key={type.key}>
                      <TypeTile type={type} marked={type.key === marked} fetch="lazy" />
                    </li>
                  ))}
              </ul>
            </AllTypesControl>
          </li>
        ) : null}
      </ul>
    </nav>
  )
}
