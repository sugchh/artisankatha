import { MinusIcon, PlusIcon } from "lucide-react"
import type { ReactNode } from "react"

/**
 * The row that opens a native disclosure (DESIGN.md, Accordion): 56 px tall at least, its words in
 * Body 700, and a plus at its right that turns into a minus while it is open. Its `<details>`
 * carries `group`, which the two marks read, so it needs no script.
 */
export function AccordionSummary({
  children,
  className = "",
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <summary
      className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-bold [&::-webkit-details-marker]:hidden ${className}`.trimEnd()}
    >
      {children}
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
  )
}
