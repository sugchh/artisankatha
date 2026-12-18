import { pieces } from "@artisankatha/shared"
import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"

import { Figure } from "@/components/editorial/figure"
import { craftCrumb } from "@/components/layout/navigation"
import { PhotoWell } from "@/components/piece/photo-well"
import { flushLink } from "@/components/ui/button-variants"
import type { CraftContentDTO } from "@/lib/content"
import { creditCaption } from "@/lib/copy"
import { phoneInset8 } from "@/lib/layout"
import { cn } from "@/lib/utils"

// The craft passage: how a piece's page ends for a shopper who wants to know the craft, after its
// two columns and before "Similar pieces". A khadi panel at the 24 px corner, named "About Kantha"
// so a screen reader tells it from the piece: the craft's name in H2, its summary in Lead, then
// "Read about Kantha" with how many of its pieces are in the stall. The line under the piece's name
// gives the place, so the passage doesn't.
//
// The photograph is the craft's own, from its content file, with its credit as its caption where
// the licence asks. A piece's photograph never stands for it. From 1,024 px it takes five parts of
// twelve at the left. Until the owner supplies one the words take both parts: the name, the link
// and the count at the left, and the summary beside them.
const HALVES = "lg:grid lg:grid-cols-[5fr_7fr] lg:gap-x-12"

export function CraftPassage({
  craft,
  content,
  count,
}: {
  craft: Readonly<{ handle: string; name: string }>
  /** The craft's content file. A craft without one has no page to read about it on. */
  content: CraftContentDTO
  /** How many of the craft's pieces are for sale, or null when the stall couldn't be read. */
  count: number | null
}) {
  const photo = content.hero
  return (
    <section
      aria-label={`About ${craft.name}`}
      className={cn(
        "mt-12 rounded-lg border border-transparent bg-khadi p-8 lg:p-10 xl:mt-16",
        phoneInset8,
        photo && `${HALVES} lg:items-center`
      )}
    >
      {photo ? (
        <Figure caption={creditCaption(photo)} className="mb-8 lg:mb-0">
          <PhotoWell
            src={photo.url}
            alt={photo.alt}
            sizes="(min-width: 90rem) 470px, (min-width: 64rem) 36vw, 90vw"
            fetch="lazy"
            className="aspect-landscape rounded-tile"
          />
        </Figure>
      ) : null}
      {/* The summary stands at the right of both rows, and the second row takes what it leaves. */}
      <div className={photo ? undefined : `${HALVES} lg:grid-rows-[auto_1fr]`}>
        <h2 className="text-h2">{craft.name}</h2>
        <p
          className={cn(
            "mt-4 max-w-measure text-lead",
            !photo && "lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0"
          )}
        >
          {content.summary}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-1 lg:self-start">
          <Link href={{ pathname: craftCrumb(craft).path }} className={cn(flushLink, "shrink")}>
            Read about {craft.name}
            <ArrowRightIcon size={20} aria-hidden="true" focusable="false" />
          </Link>
          {count === null ? null : (
            <p className="text-small text-dust">{`${pieces(count)} in the stall`}</p>
          )}
        </div>
      </div>
    </section>
  )
}
