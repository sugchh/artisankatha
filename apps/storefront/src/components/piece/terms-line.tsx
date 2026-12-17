import { PauseNotice } from "@/components/feedback/pause-notice"
import type { TonedLine } from "@/lib/product"

/** A toned line's words: in ink, or muted. The buy row's terms and the phone bar's line read it. */
export const LINE_TONE = { ink: "text-kajal", muted: "text-dust" } as const

/**
 * The service line 12 px under a buy row's button, and the pause notice under it while ordering is
 * paused (ADR 0126): the row that adds and the row turned off for a reserved piece say them alike.
 */
export function TermsLine({
  terms,
  pauseNotice,
}: {
  terms: TonedLine
  pauseNotice: string | null
}) {
  return (
    <>
      <p className={`mt-3 text-small ${LINE_TONE[terms.tone]}`}>{terms.text}</p>
      {pauseNotice ? (
        <div className="mt-4">
          <PauseNotice notice={pauseNotice} />
        </div>
      ) : null}
    </>
  )
}
