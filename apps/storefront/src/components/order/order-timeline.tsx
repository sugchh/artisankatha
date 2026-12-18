import { CheckIcon, ExternalLinkIcon } from "lucide-react"

import { tallSmallLink } from "@/lib/layout"
import type { TimelineStepView, TrackingView } from "@/lib/order"

// The order's timeline (DESIGN.md): a real ordered list of steps, never a drawn bar. Each step has
// a 28 px marker and its words: done, a neem disc with a cotton check; now, cotton in a 2 px kajal
// ring round a 10 px kajal dot, with aria-current="step"; still to come, cotton in a 2 px sutli
// ring. A screen reader hears each state as a word too, so no state rests on its colour or shape
// alone. Between markers runs a 2 px dashed jute line, never a filled track. Below 768 px the list
// stands, a 28 px rail holding each marker and the line under it, the words 16 px beside, where a
// long word, such as the email address the payment-confirming tracker names, breaks; from
// 768 px it runs across a khadi panel, each marker and its line on one row and the words under
// them. A step there needs 7rem, its widest word (an AWB) and 1rem of padding, so the band is a
// grid of as many 7rem columns as it holds: with the text enlarged, the steps that can't have a
// column go to the next row, 24 px below. From the moment the parcel is booked, On its way carries
// "Track the parcel", a neem link to the courier's own tracking page in a new tab with a 16 px
// external-link, the link's last word and the icon kept together; under it the AWB, one long word
// that breaks anywhere rather than widen its column, and the courier's last scan with its day, in
// Small dust (ADR 0141).

const STATE_WORDS: Record<TimelineStepView["state"], string> = {
  done: "done",
  current: "now",
  upcoming: "still to come",
}

function Marker({ state }: { state: TimelineStepView["state"] }) {
  if (state === "done") {
    return (
      <span className="flex size-7 shrink-0 items-center justify-center rounded-pill bg-neem text-cotton">
        <CheckIcon size={16} aria-hidden="true" focusable="false" />
      </span>
    )
  }
  return (
    <span
      className={`flex size-7 shrink-0 items-center justify-center rounded-pill border-2 bg-cotton ${state === "current" ? "border-kajal" : "border-sutli"}`}
    >
      {state === "current" ? <span className="size-2.5 rounded-pill bg-kajal" /> : null}
    </span>
  )
}

/**
 * The parcel's way under On its way. Its link's name for a screen reader is the next step's, so the
 * page's two links to the courier's page read alike.
 */
function Tracking({ tracking }: { tracking: TrackingView }) {
  return (
    <span className="mt-1 flex flex-col items-start gap-1 text-small">
      <a
        href={tracking.url}
        target="_blank"
        rel="noopener noreferrer"
        className={`${tallSmallLink} font-bold text-neem underline decoration-1 underline-offset-4 transition-[color,text-decoration-color] hover:text-kajal hover:decoration-2 active:text-kajal active:decoration-2`}
      >
        Track the{" "}
        <span className="whitespace-nowrap">
          parcel
          <span className="sr-only">, on the courier&apos;s site</span>
          <ExternalLinkIcon
            size={16}
            className="ml-1 inline align-[-3px]"
            aria-hidden="true"
            focusable="false"
          />
        </span>
      </a>
      <span className="wrap-anywhere text-dust">{tracking.awb}</span>
      {tracking.courierStatus ? <span className="text-dust">{tracking.courierStatus}</span> : null}
    </span>
  )
}

export function OrderTimeline({
  steps,
  label,
}: {
  steps: readonly TimelineStepView[]
  /** The list's name for a screen reader: "Your order's progress". */
  label: string
}) {
  return (
    <ol
      aria-label={label}
      className="flex flex-col md:grid md:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] md:gap-y-6 md:rounded-lg md:bg-khadi md:px-8 md:py-7"
    >
      {steps.map((step, index) => {
        const last = index === steps.length - 1
        return (
          <li
            key={step.key}
            aria-current={step.state === "current" ? "step" : undefined}
            className="flex gap-4 md:flex-col md:gap-3"
          >
            <span
              aria-hidden="true"
              className="flex w-7 shrink-0 flex-col items-center md:w-auto md:flex-row"
            >
              <Marker state={step.state} />
              {last ? null : (
                <span className="min-h-5 flex-1 border-l-2 border-dashed border-jute md:min-h-0 md:border-t-2 md:border-l-0" />
              )}
            </span>
            <span
              className={`flex min-w-0 flex-col gap-1 wrap-break-word ${last ? "" : "pb-4 md:pr-4 md:pb-0"}`}
            >
              <span className="text-body font-bold text-kajal">
                {step.name}
                <span className="sr-only">, {STATE_WORDS[step.state]}</span>
              </span>
              {step.detail ? <span className="text-small text-dust">{step.detail}</span> : null}
              {step.tracking ? <Tracking tracking={step.tracking} /> : null}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
