import { CircleAlertIcon } from "lucide-react"
import type { RefObject } from "react"

// What to fix after a refused press on a longer form (DESIGN.md, Error summary). The island that
// draws it moves the focus to it.

type SummaryProps = Readonly<{
  /** The form's id, which each field's id starts with. */
  id: string
  heading: string
  problems: readonly (readonly [string, string])[]
  summaryRef: RefObject<HTMLDivElement | null>
}>

/** "Fix 2 things to continue", then a link to each field, in the form's order, worded as its error. */
export function ErrorSummary({ id, heading, problems, summaryRef }: SummaryProps) {
  return (
    <div
      ref={summaryRef}
      tabIndex={-1}
      aria-labelledby={`${id}-problems`}
      // A group, since a plain box can't carry a name.
      role="group"
      className="flex gap-3 rounded-sm border-2 border-rani bg-cotton px-5 py-4 text-body text-kajal"
    >
      <CircleAlertIcon
        size={20}
        className="mt-0.5 size-5 shrink-0 text-rani"
        aria-hidden="true"
        focusable="false"
      />
      <div>
        <h2 id={`${id}-problems`} className="text-body font-bold">
          {heading}
        </h2>
        <ul className="mt-1">
          {problems.map(([name, message]) => (
            <li key={name}>
              <a
                href={`#${id}-${name}`}
                className="inline-flex min-h-11 items-center text-body"
                onClick={(event) => {
                  // The link's own jump would leave the focus behind, so it moves the focus too.
                  event.preventDefault()
                  document.getElementById(`${id}-${name}`)?.focus()
                }}
              >
                {message}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
