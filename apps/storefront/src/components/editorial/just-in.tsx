import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"

import { NEW_IN } from "@/components/layout/navigation"
import type { PhotoFetch } from "@/components/piece/photograph"
import { PieceGrid, firstRowFetch } from "@/components/piece/piece-card"
import { buttonVariants, rowButton } from "@/components/ui/button-variants"
import { pageContainer } from "@/lib/layout"
import { withoutArrivalBadge, withoutCraftLine, type Piece } from "@/lib/piece"
import { cn } from "@/lib/utils"

// "Just in at the stall": the newest pieces as cards, one row of five from 1,024 px (ADR 0176), one
// of four from 768 px, as every row of pieces (ADR 0073), two rows of three from 640 px and two by
// two below it. A card with no place in its rows is hidden, and its photograph, which waits until
// the card nears the screen, is never fetched. Its cards leave out the arrival badge, and the craft
// and district (DESIGN.md, Piece card).
// While the plate shows a batch, its photographs fill the first screen, so every photograph here
// waits until it nears the screen. With no batch, Just in's first row sits in a phone's first
// screen, and its photographs are fetched as the shop's are: the first of them is the home's LCP.
const SEE_ALL = "See everything new"

/**
 * The fifth and sixth cards show where the rows are three across, from 640 to 767 px, and the fifth
 * also where the row is five, from 1,024 px.
 */
const shownAt = (index: number) =>
  index < 4 ? undefined : index === 4 ? "max-sm:hidden md:max-lg:hidden" : "max-sm:hidden md:hidden"

/** A piece as Just in draws it: its name, its price, and a badge that says more than "just in". */
const asJustIn = (piece: Piece) => withoutCraftLine(withoutArrivalBadge(piece))

/** The section's heading, the home's and the row's: the section is named by it. */
function JustInHeading() {
  return (
    <h2 id="just-in-heading" className="text-h2 text-kajal">
      Just in at the stall
    </h2>
  )
}

/**
 * The section over the pieces the home chose for it, six at most (lib/home.ts), or nothing while
 * the stall has no piece: an empty section reads as a closed shop.
 * "See everything new" leads to the shop twice, and one of the two shows at a time: a link by the
 * heading from 768 px, and on a phone a full-width pill under the cards, where a thumb reaches it.
 * A button's classes show it with `inline-flex`, so cn drops that class where `hidden` comes after.
 */
export function JustInSection({
  pieces,
  first,
}: {
  pieces: readonly Piece[]
  /** Whether no photograph stands above the section, so its first row is the first screen's. */
  first: boolean
}) {
  if (pieces.length === 0) return null
  return (
    <section
      aria-labelledby="just-in-heading"
      className={`${pageContainer} mt-12 lg:mt-16 xl:mt-24`}
    >
      <div className="flex items-end justify-between gap-6">
        <JustInHeading />
        <Link
          href={NEW_IN.href}
          className={cn(buttonVariants({ variant: "link" }), "-mr-2 hidden md:inline-flex")}
        >
          {SEE_ALL}
          <ArrowRightIcon size={20} focusable="false" />
        </Link>
      </div>
      <PieceGrid
        pieces={pieces.map(asJustIn)}
        as="h3"
        className="mt-6 lg:mt-8"
        cellClassName={shownAt}
        layout="five"
        photoFetch={first ? firstRowFetch : () => "lazy"}
      />
      <Link href={NEW_IN.href} className={cn(rowButton("outline"), "mt-8 md:hidden")}>
        {SEE_ALL}
        <ArrowRightIcon size={20} focusable="false" />
      </Link>
    </section>
  )
}

/** Just in's row: four pieces, as many as a row holds from 768 px. */
export const JUST_IN_ROW = 4

/**
 * Just in's four newest with no link of its own, under a page that already leads to the newest
 * pieces: the not-found page's, under its New in link, and the empty bag's, under its See the
 * newest pieces. Nothing while the stall has no piece. Every piece shows at every width: two
 * across on a phone, three from 640 px, four from 768 px, so from 640 to 767 px the fourth stands
 * on a second line (ADR 0073). By default the first two cards load their photographs at once, at
 * low priority, which React never preloads, so the row is safe in the not-found page that every
 * page's answer carries; the other two wait until they near the screen. A page may ask for more.
 * The place is the caller's.
 */
export function JustInRow({
  pieces,
  photoFetch = (index) => (index < 2 ? "low" : "lazy"),
  className,
}: {
  pieces: readonly Piece[]
  /** When each card's photograph is fetched, by its place in the row. */
  photoFetch?: (index: number) => PhotoFetch
  className?: string
}) {
  if (pieces.length === 0) return null
  return (
    <section aria-labelledby="just-in-heading" className={className}>
      <JustInHeading />
      <PieceGrid
        pieces={pieces.map(asJustIn)}
        as="h3"
        className="mt-6 lg:mt-8"
        layout="four"
        photoFetch={photoFetch}
      />
    </section>
  )
}
