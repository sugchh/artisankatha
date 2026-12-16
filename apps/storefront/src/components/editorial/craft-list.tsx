import { MapPinIcon } from "lucide-react"
import Link from "next/link"

import { craftCrumb } from "@/components/layout/navigation"
import { PhotoWell } from "@/components/piece/photo-well"
import { cardLink } from "@/components/ui/button-variants"
import { pieces } from "@/lib/copy"
import type { CraftRow } from "@/lib/crafts"
import { cn } from "@/lib/utils"

// The crafts index's cards (DESIGN.md, Craft tiles; Issue 263), the home's craft tiles drawn
// larger: one column on a phone, two across from 768 px, and from 1,024 px a row of two, with a 4:3
// photograph and the name in H1, then rows of three. A card adds the craft's count in Body 700 and
// the sentence its content file opens with. Its photograph says nothing, since the name describes
// it.

/** The first row's cards from 1,024 px. */
const LARGE_CARDS = 2

// How wide a card's photograph is in each layout, for the browser to pick a file.
const SIZES = {
  large: "(min-width: 90rem) 644px, (min-width: 48rem) 45vw, 90vw",
  small: "(min-width: 90rem) 421px, (min-width: 64rem) 30vw, (min-width: 48rem) 45vw, 90vw",
} as const

/** The crafts as cards, in the rows' order. The first photograph is the page's largest paint. */
export function CraftCards({ rows }: { rows: readonly CraftRow[] }) {
  return (
    <ul className="mt-10 grid gap-x-5 gap-y-10 md:grid-cols-2 md:gap-y-12 lg:mt-16 lg:grid-cols-6 lg:gap-x-6">
      {rows.map((row, index) => (
        <CraftCard
          key={row.craft.handle}
          row={row}
          large={index < LARGE_CARDS}
          first={index === 0}
        />
      ))}
    </ul>
  )
}

function CraftCard({ row, large, first }: { row: CraftRow; large: boolean; first: boolean }) {
  const { craft, images, place, count, summary } = row
  return (
    <li className={cn("relative", large ? "lg:col-span-3" : "lg:col-span-2")}>
      <PhotoWell
        src={images[0]?.url ?? null}
        sizes={large ? SIZES.large : SIZES.small}
        fetch={first ? "high" : "lazy"}
        className={cn("aspect-square rounded-lg", large && "lg:aspect-landscape")}
      />
      <h2 className={cn("mt-4 text-h2", large && "lg:text-h1")}>
        <Link href={{ pathname: craftCrumb(craft).path }} className={cardLink}>
          {craft.name}
        </Link>
      </h2>
      <p className="mt-2 flex items-start gap-1.5 text-small text-dust">
        <MapPinIcon
          size={16}
          className="mt-0.5 size-4 shrink-0 text-neem"
          aria-hidden="true"
          focusable="false"
        />
        {place}
      </p>
      <p className="mt-1 font-bold">{pieces(count)}</p>
      <p className="mt-2 max-w-measure">{summary}</p>
    </li>
  )
}
