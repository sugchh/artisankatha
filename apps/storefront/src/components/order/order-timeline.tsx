import { CheckIcon } from "lucide-react"

import type { TimelineStepView } from "@/lib/order"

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
// column go to the next row, 24 px below. Once the parcel is booked, the way will carry "Track the
// parcel" with the AWB and the courier's last scan (slice 65).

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
            </span>
          </li>
        )
      })}
    </ol>
  )
}
