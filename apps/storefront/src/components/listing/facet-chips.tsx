import { XIcon } from "lucide-react"
import Link from "next/link"
import type { UrlObject } from "node:url"

import { flushLink } from "@/components/ui/button-variants"
import type { Chip } from "@/lib/listing"

// The applied filters (DESIGN.md, Filter pill): a chip for each ticked value, after the count. A
// chip is a filter pill that is on, haldi-soft in a kajal edge with its words at 700, and a 16 px
// x after them. It is a link to the listing without its value, and the whole pill is the link's
// 44 px target. The pills wrap with 12 px between them. A chip is never wider than its row: at
// enlarged text its words wrap inside it, and it grows taller. "Clear all filters" ends the row,
// except on an empty result, whose empty state has its own (ADR 0063). Its words start 12 px after
// the last chip, or on the column's line when the row wraps it onto a line of its own.
const CHIP =
  "inline-flex min-h-11 max-w-full items-center gap-2 rounded-pill border border-kajal bg-haldi-soft px-4 py-2 text-body font-bold text-kajal no-underline transition-colors hover:bg-khadi active:bg-khadi"

/** The row of chips, and "Clear all filters" at its end when `clearHref` is given. */
export function FacetChips({
  chips,
  hrefFor,
  clearHref,
}: {
  chips: readonly Chip[]
  /** Where a chip leads: the listing without its value. */
  hrefFor: (chip: Chip) => UrlObject
  clearHref: UrlObject | null
}) {
  return (
    <ul aria-label="Applied filters" className="flex max-w-full flex-wrap items-center gap-3">
      {chips.map((chip) => (
        <li key={`${chip.key}=${chip.value}`} className="max-w-full">
          {/* The name holds the words the eye reads, so speech can press the chip by them. */}
          <Link href={hrefFor(chip)} aria-label={`Remove filter: ${chip.label}`} className={CHIP}>
            {chip.label}
            <XIcon size={16} className="size-4 shrink-0" aria-hidden="true" focusable="false" />
          </Link>
        </li>
      ))}
      {clearHref ? (
        <li>
          <Link href={clearHref} className={flushLink}>
            Clear all filters
          </Link>
        </li>
      ) : null}
    </ul>
  )
}
