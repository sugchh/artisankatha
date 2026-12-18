import { pieces } from "@artisankatha/shared"
import { ArrowRightIcon, MapPinIcon } from "lucide-react"
import Link from "next/link"

import { craftCrumb } from "@/components/layout/navigation"
import { PhotoWell } from "@/components/piece/photo-well"
import { cardLink } from "@/components/ui/button-variants"
import type { CraftRow } from "@/lib/crafts"

// The crafts index's rows (DESIGN.md, Craft tiles; the canvas "Crafts of India, redesigned" of 16
// December 2026): each craft one row, its square photograph first, 96 px on a phone, 128 px from
// 768 px and 160 px from 1,024 px, then beside it the name in H3, the place after a neem pin, the
// sentence its content file opens with and "See 35 pieces" with an arrow. The rows lie under jute
// rules, in one column, and in two from 1,024 px. With the text enlarged the photograph keeps its
// width and the words go under it when they can't have 7rem beside it, as the posts' rows do. A
// row is one link, its name's; its photograph says nothing, since the name describes it.

// How wide a row's photograph is in each layout, for the browser to pick a file.
const SIZES = "(min-width: 64rem) 160px, (min-width: 48rem) 128px, 96px"

/** The crafts as rows, in the answer's order. The first photograph is fetched first. */
export function CraftList({ rows }: { rows: readonly CraftRow[] }) {
  return (
    <ul className="mt-6 grid lg:mt-10 lg:grid-cols-2 lg:gap-x-12">
      {rows.map((row, index) => (
        <CraftListItem key={row.craft.handle} row={row} first={index === 0} />
      ))}
    </ul>
  )
}

function CraftListItem({ row, first }: { row: CraftRow; first: boolean }) {
  const { craft, images, place, count, summary } = row
  return (
    <li className="relative flex flex-wrap items-start gap-x-4 gap-y-3 border-b border-jute py-5 first:border-t md:gap-x-5 lg:gap-x-6 lg:py-6 lg:nth-2:border-t">
      <PhotoWell
        src={images[0]?.url ?? null}
        sizes={SIZES}
        fetch={first ? "high" : "lazy"}
        className="aspect-square w-[96px] shrink-0 rounded-thumb md:w-[128px] md:rounded-md lg:w-[160px]"
      />
      <div className="flex min-w-28 flex-1 basis-28 flex-col gap-1.5 lg:gap-2">
        <h2 className="text-h3">
          <Link href={{ pathname: craftCrumb(craft).path }} className={cardLink}>
            {craft.name}
          </Link>
        </h2>
        <p className="flex items-start gap-1.5 text-small text-dust">
          <MapPinIcon
            size={16}
            className="mt-0.5 size-4 shrink-0 text-neem"
            aria-hidden="true"
            focusable="false"
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">{place}</span>
        </p>
        <p className="max-w-measure">{summary}</p>
        <p className="mt-0.5 flex items-center gap-2 font-bold text-neem lg:mt-1">
          {/* The count is text of its own: the old store's journey reads "35 pieces" alone. */}
          <span>
            See <span>{pieces(count)}</span>
          </span>
          <ArrowRightIcon
            size={20}
            className="size-5 shrink-0"
            aria-hidden="true"
            focusable="false"
          />
        </p>
      </div>
    </li>
  )
}
