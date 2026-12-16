import { BUSINESS } from "@artisankatha/shared"
import { PauseIcon } from "lucide-react"
import { Suspense } from "react"

import { readPauseNotice } from "@/lib/data/storefront"
import { OFF_CHECKOUT, OFF_ERROR_PAGE, UNDER_SEARCH_START, pageContainer } from "@/lib/layout"

// The bar over the header (DESIGN.md, Announcement bar): the business record's sentences on neem,
// or the pause notice on haldi-soft in their place while ordering is paused (ADR 0126). One region
// with one name either way, so a screen reader can pass over it, and never a live region: what it
// says is in the page as it arrives. The padding sits on the section, so the bar and the notice are
// each 40 px tall on a line, and a sentence that wraps keeps clear of the edges. The checkout, whose own button
// says why it waits, and an error page show neither.
const GIVES_WAY = `${OFF_CHECKOUT} ${OFF_ERROR_PAGE} ${UNDER_SEARCH_START}`

function Announcement() {
  if (BUSINESS.announcement.length === 0) return null
  return (
    <section aria-label="Announcements" className={`bg-neem py-2 ${GIVES_WAY}`}>
      <div
        className={`${pageContainer} flex min-h-6 flex-col items-center justify-center md:flex-row md:flex-wrap md:gap-x-8 lg:gap-x-12`}
      >
        {BUSINESS.announcement.map((sentence) => (
          <p key={sentence} className="text-center text-small font-medium text-cotton">
            {sentence}
          </p>
        ))}
      </div>
    </section>
  )
}

function PauseBar({ notice }: { notice: string }) {
  return (
    <section aria-label="Announcements" className={`bg-haldi-soft py-2 ${GIVES_WAY}`}>
      <div className={`${pageContainer} flex min-h-6 items-center justify-center`}>
        <p className="flex items-start gap-2 text-small font-bold text-kajal">
          <PauseIcon size={20} aria-hidden="true" focusable="false" className="size-5 shrink-0" />
          {notice}
        </p>
      </div>
    </section>
  )
}

/**
 * The bar as the store's switch reads. Exported for the test, which calls it as the server does.
 */
export async function AnnouncementOrPause() {
  const notice = await readPauseNotice()
  return notice ? <PauseBar notice={notice} /> : <Announcement />
}

/**
 * The bar, read at request time. Its fallback is the announcement, so while ordering is open
 * nothing over the header changes as the read answers.
 */
export function AnnouncementBar() {
  return (
    <Suspense fallback={<Announcement />}>
      <AnnouncementOrPause />
    </Suspense>
  )
}
