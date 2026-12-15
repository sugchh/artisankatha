import { formatFullDate } from "@artisankatha/shared"

import type { Source } from "@/lib/content"

// The sources a page's text draws on (DESIGN.md, Sources): one list under the text, "Sources" in
// H3, then each source on a line of its own: its title, linked in neem at 700 to the page it was
// read from when it is a page, and its publisher after it in plain text. When every source was read
// on one day the list says so once above them, "All read on 10 October 2026."; otherwise each says
// its own. The text itself names no source.

/** A source's title, linked when it has a page, then its publisher. */
function Citation({ source }: { source: Source }) {
  return (
    <>
      {source.url ? <a href={source.url}>{source.title}</a> : source.title}
      {source.publisher ? `, ${source.publisher}` : null}
    </>
  )
}

/** The day every source was read, when there are several and each records that day, else null. */
function sharedDay(sources: readonly Source[]): string | null {
  const [first, ...rest] = sources
  const day = first?.accessed_on
  if (day === undefined || rest.length === 0) return null
  return rest.every((source) => source.accessed_on === day) ? day : null
}

export function SourcesList({ sources }: { sources: readonly Source[] }) {
  const day = sharedDay(sources)
  return (
    <section aria-labelledby="sources-heading" className="mt-8">
      <h3 id="sources-heading" className="text-h3 text-kajal">
        Sources
      </h3>
      {day ? (
        <p className="mt-3 max-w-measure text-body text-kajal">
          All read on {formatFullDate(day)}.
        </p>
      ) : null}
      <ul className="mt-3 flex max-w-measure flex-col gap-2 text-body text-kajal [&_a]:font-bold">
        {sources.map((source) => (
          <li key={source.url ?? source.title}>
            <Citation source={source} />
            {source.accessed_on && !day ? `, read on ${formatFullDate(source.accessed_on)}` : null}.
          </li>
        ))}
      </ul>
    </section>
  )
}
