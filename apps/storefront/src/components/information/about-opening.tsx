import type { AboutPhotograph, AboutWords } from "@artisankatha/shared"
import Link from "next/link"

import { ChalkGreeting } from "@/components/editorial/chalk-aside"
import { NEW_IN } from "@/components/layout/navigation"
import { PhotoWell } from "@/components/piece/photo-well"
import type { PhotoFetch } from "@/components/piece/photograph"
import { buttonVariants } from "@/components/ui/button-variants"
import { phoneInset8 } from "@/lib/layout"
import { cn } from "@/lib/utils"

// About's opening (DESIGN.md; ADR 0175): the greeting, the title, the lead and the first button,
// with six photographs, each 4:5, in columns that don't line up. ADR 0175 has Admin's About editor
// draw this page a second time, so a change here is a change there.
//
// Below 1,024 px the photographs follow the words, across the page's column. From there they stand
// at its right, half of it wide, within 540 and 588 px, and the words take the left, level with
// their middle. When the words can't have 20rem beside them, as with the text enlarged, they go over
// the photographs, whose width then grows to the whole row (the shortfall times 999, held to the row
// by their max-width).
const OPENING =
  "mt-4 flex flex-col gap-y-8 lg:mt-6 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-x-6 xl:gap-x-16"
const WORDS = "flex max-w-140 flex-col items-start gap-3 md:gap-5 lg:flex-1"
const BESIDE =
  "lg:max-w-full lg:flex-[0_0_max(clamp(540px,50%,588px),calc((20rem+564px-100%)*999))]"

// The photographs' box, and where each stands in it, in the px of the owner's drawing: below 640 px
// two columns of three, 135 px wide and 16 px apart in a box of 286 by 574.25, the right one 36 px
// lower; from there three columns of two, 180 px wide and 24 px apart in a box of 588 by 528, the
// middle one 54 px lower. The box takes the width it is given, and everything in it keeps its share.
// The order goes down one column and then the next, at every width.
const BOX = "relative aspect-[286/574.25] sm:aspect-[588/528]"
const FRAME = "absolute aspect-piece w-[calc(135/286*100%)] rounded-thumb sm:w-[calc(180/588*100%)]"
/**
 * Where each photograph stands, and when the browser asks for it. A phone's first screen shows no
 * more than the top two of each column, so the lowest two wait until the screen nears them.
 */
const PLACES: readonly Readonly<{ className: string; fetch: PhotoFetch }>[] = [
  { className: "top-0 left-0", fetch: "high" },
  {
    className: "top-[calc(184.75/574.25*100%)] left-0 sm:top-[calc(249/528*100%)]",
    fetch: "eager",
  },
  {
    className:
      "top-[calc(369.5/574.25*100%)] left-0 sm:top-[calc(54/528*100%)] sm:left-[calc(204/588*100%)]",
    fetch: "lazy",
  },
  {
    className:
      "top-[calc(36/574.25*100%)] left-[calc(151/286*100%)] sm:top-[calc(303/528*100%)] sm:left-[calc(204/588*100%)]",
    fetch: "eager",
  },
  {
    className:
      "top-[calc(220.75/574.25*100%)] left-[calc(151/286*100%)] sm:top-0 sm:left-[calc(408/588*100%)]",
    fetch: "eager",
  },
  {
    className:
      "top-[calc(405.5/574.25*100%)] left-[calc(151/286*100%)] sm:top-[calc(249/528*100%)] sm:left-[calc(408/588*100%)]",
    fetch: "lazy",
  },
]
// How wide a photograph is drawn, for the browser to pick a file.
const SIZES = "(min-width: 64rem) 180px, (min-width: 40rem) 29vw, 44vw"

export function AboutOpening({
  words,
  photographs,
}: {
  words: AboutWords
  /** The saved version's six, or none: then the words stand alone. */
  photographs: readonly AboutPhotograph[]
}) {
  return (
    <div className={OPENING}>
      <div className={WORDS}>
        <ChalkGreeting words={words.greeting} />
        <h1 className="text-display text-kajal">{words.title}</h1>
        <p className="text-lead text-kajal">{words.lead}</p>
        <Link
          href={NEW_IN.href}
          className={cn(buttonVariants({ size: "lg" }), phoneInset8, "mt-2 max-w-full")}
        >
          {words.first_button}
        </Link>
      </div>
      {photographs.length > 0 ? (
        <div className={cn(BOX, BESIDE)}>
          {PLACES.map(({ className, fetch }, at) => {
            const photograph = photographs[at]
            // One photograph can stand in two places, so its place is its key.
            return photograph ? (
              <PhotoWell
                key={at}
                src={photograph.url}
                alt={photograph.alt}
                sizes={SIZES}
                fetch={fetch}
                className={cn(FRAME, className)}
              />
            ) : null
          })}
        </div>
      ) : null}
    </div>
  )
}
