import type { ReactNode } from "react"

const HEADING = { h2: "text-h2", h3: "text-h3" } as const

/**
 * The one empty state (DESIGN.md, "Skeletons and empty states"): a panel in a 1px jute edge at
 * the 24px radius, 24px inside on a phone and 40px from 768px, on the column's left line. Then a
 * heading, one sentence at the measure and one action. The heading is an h2 straight under a
 * page's h1, and an h3 under a section's h2, so a page skips no heading level.
 */
export function EmptyState({
  as: Heading = "h2",
  heading,
  sentence,
  action,
}: {
  as?: keyof typeof HEADING
  heading: string
  sentence: string
  action: ReactNode
}) {
  return (
    <section className="flex flex-col items-start gap-5 rounded-lg border border-jute p-6 md:p-10">
      <Heading className={`${HEADING[Heading]} text-kajal`}>{heading}</Heading>
      <p className="max-w-measure text-body text-kajal">{sentence}</p>
      {action}
    </section>
  )
}
