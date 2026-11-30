import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"

import { NEW_IN } from "@/components/layout/navigation"
import { PIECE_GRID, PieceCard, firstRowFetch } from "@/components/piece/piece-card"
import { buttonVariants, rowButton } from "@/components/ui/button-variants"
import { listPieces } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"
import { cn } from "@/lib/utils"

// "Just in at the stall": the newest pieces as cards, one row of four from 1,024 px, two rows of
// three from 640 px and two by two below it. So the fifth and sixth cards are hidden outside 640
// to 1,023 px, and their photographs, which wait until a card nears the screen, are never fetched.
// The old store lets every photograph here wait, since the plate's photographs fill the first
// screen. This plate has none until slice 28, so Just in's first row sits in a phone's first
// screen, and its photographs are fetched as the shop's are: the first of them is the home's LCP.
const JUST_IN_PIECES = 6
const SEE_ALL = "See everything new"

/** The fifth and sixth cards show only where the rows are three across. */
const shownAt = (index: number) => (index >= 4 ? "max-sm:hidden lg:hidden" : undefined)

/**
 * The section, or nothing while the stall has no piece: an empty section reads as a closed shop.
 * "See everything new" leads to the shop twice, and one of the two shows at a time: a link by the
 * heading from 768 px, and on a phone a full-width pill under the cards, where a thumb reaches it.
 * A button's classes show it with `inline-flex`, so cn drops that class where `hidden` comes after.
 */
export async function JustInSection() {
  const pieces = await listPieces(JUST_IN_PIECES)
  if (pieces.length === 0) return null
  return (
    <section
      aria-labelledby="just-in-heading"
      className={`${pageContainer} mt-12 lg:mt-16 xl:mt-24`}
    >
      <div className="flex items-end justify-between gap-6">
        <h2 id="just-in-heading" className="text-h2 text-kajal">
          Just in at the stall
        </h2>
        <Link
          href={NEW_IN.href}
          className={cn(buttonVariants({ variant: "link" }), "-mr-2 hidden md:inline-flex")}
        >
          {SEE_ALL}
          <ArrowRightIcon size={20} focusable="false" />
        </Link>
      </div>
      <ul role="list" className={`mt-6 lg:mt-8 ${PIECE_GRID}`}>
        {pieces.map((piece, index) => (
          <li key={piece.handle} className={shownAt(index)}>
            <PieceCard piece={piece} as="h3" fetch={firstRowFetch(index)} />
          </li>
        ))}
      </ul>
      <Link href={NEW_IN.href} className={cn(rowButton("outline"), "mt-8 md:hidden")}>
        {SEE_ALL}
        <ArrowRightIcon size={20} focusable="false" />
      </Link>
    </section>
  )
}
