import type { Craft } from "@artisankatha/shared"
import { MinusIcon, PlusIcon } from "lucide-react"

import { BESIDE_WORDS } from "@/components/editorial/craft-opening"
import { Markdown } from "@/components/editorial/markdown"
import { SourcesList } from "@/components/editorial/sources-list"
import type { CraftContentDTO } from "@/lib/content"
import { cn } from "@/lib/utils"

// A craft's story: how it is made, where it comes from, and the sources that say so.
//
// Below 1,024 px it is an accordion row that opens with the page, so a shopper who came for the
// pieces can fold it away: a native <details>, so it needs no script. The h2 stays outside the
// summary, where a screen reader still finds it, and isn't drawn, since the row says the same. From
// 1,024 px the row goes and the h2 shows. A story folded on a phone held upright would then stay
// folded with nothing to open it, so from that width the browser shows the story's own box,
// `::details-content`, whether or not it is open.
//
// With no photograph the story stands beside the page's words from 1,024 px. With one, it is a row
// of its own under them: its h2 in columns 1 to 4, and the story in columns 6 to 12.
const LAYOUT = {
  beside: { section: `lg:mt-0 ${BESIDE_WORDS}`, heading: "lg:mb-4", story: "" },
  row: {
    section: "xl:mt-16 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-6",
    heading: "lg:col-start-1 lg:col-end-5",
    story: "lg:col-start-6 lg:col-end-13",
  },
} as const

export function CraftStory({
  craft,
  content,
  layout,
}: {
  craft: Pick<Craft, "name">
  content: Pick<CraftContentDTO, "body" | "sources">
  layout: keyof typeof LAYOUT
}) {
  const classes = LAYOUT[layout]
  return (
    <section aria-labelledby="about-heading" className={cn("mt-12", classes.section)}>
      <h2 id="about-heading" className={cn("sr-only text-h2 lg:not-sr-only", classes.heading)}>
        About {craft.name}
      </h2>
      <details
        open
        className={cn(
          "group border-y-1 border-jute lg:border-y-0 lg:details-content:[content-visibility:visible]",
          classes.story
        )}
      >
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-bold lg:hidden [&::-webkit-details-marker]:hidden">
          About {craft.name}
          <PlusIcon
            size={20}
            className="size-5 shrink-0 group-open:hidden"
            aria-hidden="true"
            focusable="false"
          />
          <MinusIcon
            size={20}
            className="hidden size-5 shrink-0 group-open:block"
            aria-hidden="true"
            focusable="false"
          />
        </summary>
        <div className="pb-6 lg:pb-0">
          <Markdown body={content.body} />
          <SourcesList sources={content.sources} />
        </div>
      </details>
    </section>
  )
}
