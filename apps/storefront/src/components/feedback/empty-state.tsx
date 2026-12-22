import type { ReactNode } from "react"

import { phoneInset6 } from "@/lib/layout"
import { cn } from "@/lib/utils"

const HEADING = { h1: "text-h1", h2: "text-h2", h3: "text-h3" } as const

/**
 * The one empty state (DESIGN.md, "The loader and empty states"): a panel in a 1px jute edge at
 * the 24px radius, 24px inside on a phone and 40px from 768px, on the column's left line. Then the
 * page's chalk aside where it has one, straight over the heading, one sentence at the measure and
 * one action. The heading is an h2 straight under a page's h1, and an h3 under a section's h2, so a
 * page skips no heading level. Where the empty state is the whole page, as the empty bag is, its
 * heading is the page's one h1. With the text enlarged on a phone, its side padding keeps its
 * share of the screen, so the words keep their room.
 */
export function EmptyState({
  as: Heading = "h2",
  aside,
  heading,
  sentence,
  action,
}: {
  as?: keyof typeof HEADING
  aside?: ReactNode
  heading: string
  sentence: string
  action: ReactNode
}) {
  return (
    <section
      className={`flex flex-col items-start gap-5 rounded-lg border border-jute p-6 md:p-10 ${phoneInset6}`}
    >
      <div>
        {aside}
        {/* A page's one h1 can take the focus, as after a removal empties the bag (ADR 0085). */}
        <Heading
          tabIndex={Heading === "h1" ? -1 : undefined}
          className={cn(HEADING[Heading], "text-kajal", aside && "mt-1")}
        >
          {heading}
        </Heading>
      </div>
      <p className="max-w-measure text-body text-kajal">{sentence}</p>
      {action}
    </section>
  )
}
