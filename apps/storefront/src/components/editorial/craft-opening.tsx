import type { Craft } from "@artisankatha/shared"
import type { ReactNode } from "react"

import { ChalkAside } from "@/components/editorial/chalk-aside"
import { Figure } from "@/components/editorial/figure"
import { PhotoWell } from "@/components/piece/photo-well"
import type { CraftContentDTO } from "@/lib/content"
import { creditCaption } from "@/lib/copy"
import type { CraftFigure } from "@/lib/crafts"
import { cn } from "@/lib/utils"

// The head of a craft's page (DESIGN.md; Issue 263): the page's chalk aside, then the craft's name
// as the h1 with its name in its own script beside it on the baseline, in dust at 400 one step
// smaller, then its summary and its figures. From 1,024 px these words take columns 1 to 7, and
// columns 8 to 12 hold the craft's photograph or, while its content file names none, its story, so
// the head is never half empty.

// The words stay in view while the story beside them scrolls, 24 px under the header's pinned row,
// as a piece's buy column does, on a screen tall enough to hold them: the tallest of the five crafts
// need 241 px, and the row is pinned from 30rem.
const IN_VIEW =
  "lg:top-[calc(var(--header-row-height)+--spacing(6))] lg:[@media(min-height:20rem)]:sticky"

/** The place beside the words from 1,024 px. Below it, what stands there follows the words. */
export const BESIDE_WORDS = "lg:col-start-8 lg:col-end-13 lg:row-start-1"

export function CraftOpening({
  craft,
  summary,
  figures,
  beside,
}: {
  craft: Craft
  summary: string
  figures: readonly CraftFigure[]
  /** The photograph or the story, with `BESIDE_WORDS` among its classes. */
  beside: ReactNode
}) {
  return (
    <div className="mt-4 flex flex-col lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-6">
      <div className={`lg:col-start-1 lg:col-end-8 lg:row-start-1 ${IN_VIEW}`}>
        <ChalkAside state="craftPage" />
        {/* The space keeps the two names two words, "Kantha কাঁথা". The gap draws it. */}
        <h1 className="mt-2 flex flex-wrap items-baseline gap-x-3 text-h1">
          {craft.name}{" "}
          <span lang={craft.native_lang} className="text-h2 font-normal text-dust">
            {craft.native_name}
          </span>
        </h1>
        <p className="mt-4 max-w-measure text-lead">{summary}</p>
        <Figures figures={figures} />
      </div>
      {beside}
    </div>
  )
}

// A figure that leads somewhere is one link, its value, whose target and focus ring go round its label
// too (theme.css's card-link). Below 1,024 px, where what it leads to is a long way down, both are
// underlined in neem. From there they look like any other figure until the pointer is over them.
const FIGURE_LINK = "text-neem underline decoration-1 underline-offset-4"
const PLAIN_FROM_LG = "lg:no-underline lg:group-hover:underline"

/**
 * Each figure in H2 over its label in Small dust, 40 px apart. A description list, so a screen
 * reader hears the label with its value: the label comes first in the page and is drawn under it.
 */
function Figures({ figures }: { figures: readonly CraftFigure[] }) {
  return (
    <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4">
      {figures.map(({ label, value, href }) => (
        <div key={label} className="group relative flex flex-col-reverse">
          <dt
            className={cn(
              "mt-1 text-small text-dust",
              href && `${FIGURE_LINK} ${PLAIN_FROM_LG} lg:text-dust`
            )}
          >
            {label}
          </dt>
          <dd className="text-h2 lining-nums">
            {href ? (
              <a
                href={href}
                aria-label={`${value} ${label}`}
                className={`card-link ${FIGURE_LINK} ${PLAIN_FROM_LG} lg:text-kajal`}
              >
                {value}
              </a>
            ) : (
              value
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * The craft's own photograph, at 4:3 and the 24 px corner: beside the words from 1,024 px, and over
 * them below it. It is the page's largest image, so it is fetched first. A piece's photograph never
 * stands in for it: the cards below carry the pieces.
 */
export function CraftPhotograph({ hero }: { hero: NonNullable<CraftContentDTO["hero"]> }) {
  return (
    <Figure
      caption={creditCaption(hero)}
      className={`order-first mb-8 lg:order-none lg:mb-0 ${BESIDE_WORDS}`}
    >
      <PhotoWell
        src={hero.url}
        alt={hero.alt}
        sizes="(min-width: 90rem) 533px, (min-width: 64rem) 38vw, 90vw"
        fetch="high"
        className="aspect-landscape rounded-lg"
      />
    </Figure>
  )
}
