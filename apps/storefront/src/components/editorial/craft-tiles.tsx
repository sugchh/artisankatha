import { pieces } from "@artisankatha/shared"
import type { CatalogImageDTO } from "@artisankatha/shared"
import Link from "next/link"

import { CRAFTS_OF_INDIA, craftCrumb } from "@/components/layout/navigation"
import { PhotoWell } from "@/components/piece/photo-well"
import { cardLink } from "@/components/ui/button-variants"
import type { CraftRow } from "@/lib/crafts"
import { pageContainer, phonePairs } from "@/lib/layout"
import { cn } from "@/lib/utils"

// The craft tiles (DESIGN.md, Craft tiles; Issue 263), the home's under Just in and those under a
// search with no match: one for each craft with pieces for sale, most sold first. The craft's name
// is in English alone, since its own page carries its native name. On a phone two stand across,
// with the photograph at the 24 px corner and the name in H2, or one when the enlarged text needs
// the width. Three across from 640 px and five from 1,024 px are smaller, at the 16 px corner with
// the name in H3.
const GRID = `grid ${phonePairs} gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-5 lg:gap-x-6`
// How wide a tile's photograph is in each layout, for the browser to pick a file.
const SIZES = "(min-width: 90rem) 243px, (min-width: 64rem) 17vw, (min-width: 40rem) 30vw, 44vw"
/** One tile alone is no row of crafts, so the section waits for a second craft. */
const FEWEST = 2

/** The tiles. A craft shows its first photograph unless the page chose another. */
export function CraftTiles({
  rows,
  photos,
  className,
}: {
  rows: readonly CraftRow[]
  /** The photograph the page chose for each craft's tile, by the craft's handle. */
  photos?: ReadonlyMap<string, CatalogImageDTO | null>
  className?: string
}) {
  return (
    <ul className={cn(GRID, className)}>
      {rows.map(({ craft, images, place, count }) => (
        <li key={craft.handle} className="relative">
          <PhotoWell
            src={(photos ? photos.get(craft.handle) : images[0])?.url ?? null}
            sizes={SIZES}
            fetch="lazy"
            className="aspect-square rounded-lg sm:rounded-md"
          />
          <h3 className="mt-3 text-h2 sm:text-h3">
            <Link href={{ pathname: craftCrumb(craft).path }} className={cardLink}>
              {craft.name}
            </Link>
          </h3>
          <p className="mt-1 text-small text-dust">
            {place}
            <br />
            {pieces(count)}
          </p>
        </li>
      ))}
    </ul>
  )
}

/** The home's section, or nothing while fewer than two crafts have a piece for sale. */
export function CraftTilesSection({
  rows,
  photos,
}: {
  rows: readonly CraftRow[]
  /** The photograph the home chose for each craft's tile, by the craft's handle. */
  photos: ReadonlyMap<string, CatalogImageDTO | null>
}) {
  if (rows.length < FEWEST) return null
  return (
    <section
      aria-labelledby="crafts-heading"
      className={cn(pageContainer, "mt-12 lg:mt-16 xl:mt-24")}
    >
      <h2 id="crafts-heading" className="text-h2 text-kajal">
        {CRAFTS_OF_INDIA.label}
      </h2>
      <CraftTiles rows={rows} photos={photos} className="mt-6 lg:mt-8" />
    </section>
  )
}
