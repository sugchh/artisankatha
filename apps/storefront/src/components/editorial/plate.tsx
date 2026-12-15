import { listingSearch } from "@artisankatha/shared"
import Link from "next/link"

import { ChalkAside } from "@/components/editorial/chalk-aside"
import { PhotoTrio, besideTrio, trioCell, trioTracks } from "@/components/editorial/photo-trio"
import { CRUMBS, NEW_IN, craftCrumb } from "@/components/layout/navigation"
import { buttonVariants, flushLink } from "@/components/ui/button-variants"
import type { HomePlate } from "@/lib/home"
import { pageContainer } from "@/lib/layout"
import { cn } from "@/lib/utils"

// The plate (DESIGN.md, "The plate"): the head of the home, with its one h1. With an arrival batch
// it shows the newest batch in its own photographs, with nothing set on them, beside its words: the
// home's one chalk aside, the headline, its line, and "See the new batch", the page's one haldi
// button, to the shop listing the batch. While the batch's craft has pieces beyond it, the craft's
// own link with its count follows: under the button on a phone and beside it from 768 px, or under
// it there too when enlarged text leaves the two no room on one line. From 1,024 px the words take
// columns 1 to 6, centred on the photographs in columns 7 to 12; from 768 to 1,023 px the
// photographs come first, in one row; from 640 to 767 px the words stand beside them and the button
// fits its words; below 640 px the words come first, so a phone's first screen holds the headline
// and the action, and the photographs follow. With no batch, the plate keeps the store's own
// headline, line and way into the shop. The headline is the owner's, chosen on 30 November 2026:
// how the four crafts of the line are made.
const HEADING = "Stitched, cast, woven and painted"
const LINE = "Kantha, dokra, sabai and pattachitra from West Bengal."

/** The button takes the column's width on a phone, and its words' from 640 px. */
const ACTION = cn(buttonVariants({ size: "lg" }), "max-sm:w-full")
const ACTIONS =
  "mt-2 flex w-full flex-col items-start gap-4 md:w-auto md:flex-row md:flex-wrap md:items-center md:gap-x-8"

/** The head of the home: the newest batch with its photographs, or the store's own words. */
export function Plate({ plate }: { plate: HomePlate }) {
  const batch = plate.kind === "batch" ? plate : null
  return (
    <section aria-labelledby="plate-heading" className={cn(pageContainer, "mt-6 lg:mt-10")}>
      <div className={cn("grid gap-y-6 md:gap-y-8", trioTracks)}>
        <div className={cn("flex flex-col items-start gap-6", besideTrio)}>
          {batch ? <ChalkAside state="homeNewestBatch" /> : null}
          <h1 id="plate-heading" className="text-display text-balance text-kajal">
            {batch?.heading ?? HEADING}
          </h1>
          <p className="max-w-measure text-lead text-kajal">{batch?.lead ?? LINE}</p>
          <div className={ACTIONS}>
            {batch ? (
              <Link
                href={{
                  pathname: CRUMBS.shop.path,
                  search: listingSearch({ batch: batch.batch }),
                }}
                className={ACTION}
              >
                See the new batch
              </Link>
            ) : (
              <Link href={NEW_IN.href} className={ACTION}>
                Shop all pieces
              </Link>
            )}
            {batch?.craft ? (
              // Always more pieces than the batch's, so never one.
              <Link
                href={{ pathname: craftCrumb(batch.craft).path }}
                className={cn(flushLink, "md:-mr-2")}
              >
                {`All ${batch.craft.count} ${batch.craft.name} pieces`}
              </Link>
            ) : null}
          </div>
        </div>
        {batch ? (
          <PhotoTrio photos={batch.photos} className={cn("md:row-start-1", trioCell)} />
        ) : null}
      </div>
    </section>
  )
}
