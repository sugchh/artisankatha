import { slugify } from "@artisankatha/shared"
import { CheckIcon } from "lucide-react"
import Link from "next/link"

import { OptionPending } from "@/components/piece/option-pending"
import { lowerFirst } from "@/lib/copy"
import { closedReason, type OptionGroup } from "@/lib/product"
import { cn } from "@/lib/utils"

// The option picker, as in the old store: one group for each option, its values as 44 px pills in a
// wrapping row. Each value is a link to the page of the variant it leads to, so the choice lives in
// `?variant=` and needs no island and no submit: a plain request the server answers (ADR 0114). The
// selected value is the haldi-soft pill in a kajal edge at 700, with aria-current and a 16 px tick,
// so the state is never colour alone. A value that is sold out, or a combination the piece doesn't
// come in, is no link: muted, with its reason in words beside it. A piece of one variant has none.
// A press keeps the page's place, as a filter's tick does (DESIGN.md), and the pressed pill takes the
// chosen look while the server answers. A pill is never wider than its row: a long value wraps
// inside it, as a filter pill's does.
const CHIP =
  "inline-flex min-h-11 max-w-full items-center gap-2 rounded-pill border px-4 py-2 text-body leading-5 no-underline wrap-anywhere transition-[color,background-color,border-color]"

export function OptionPicker({
  groups,
  handle,
  className,
}: {
  groups: readonly OptionGroup[]
  handle: string
  className?: string
}) {
  return (
    <div className={cn("flex flex-col gap-6", className)}>
      {groups.map((group) => {
        const id = `option-${slugify(group.title)}`
        return (
          <div key={group.title}>
            <p id={id} className="text-small font-bold text-kajal">
              {group.title}
            </p>
            <ul aria-labelledby={id} className="mt-2 flex flex-wrap gap-2">
              {group.choices.map((choice) => {
                const closed = closedReason(choice)
                return (
                  <li key={choice.value} className="min-w-0">
                    {closed === null ? (
                      <Link
                        href={{
                          pathname: `/products/${handle}`,
                          query: { variant: choice.variant_id },
                        }}
                        scroll={false}
                        aria-current={choice.selected ? "true" : undefined}
                        className={cn(
                          CHIP,
                          "relative isolate",
                          choice.selected
                            ? "border-kajal bg-haldi-soft font-bold text-kajal"
                            : "border-sutli bg-cotton font-medium text-kajal hover:bg-khadi active:bg-khadi"
                        )}
                      >
                        {choice.selected ? (
                          <CheckIcon
                            size={16}
                            className="size-4"
                            aria-hidden="true"
                            focusable="false"
                          />
                        ) : null}
                        {choice.value}
                        {choice.reason ? ` (${lowerFirst(choice.reason)})` : null}
                        <OptionPending />
                      </Link>
                    ) : (
                      // A disabled control stays focusable and says why: a button, since ARIA gives a
                      // plain span no disabled state.
                      <button
                        type="button"
                        aria-disabled="true"
                        className={cn(CHIP, "border-sutli bg-khadi font-medium text-dust")}
                      >
                        {choice.value} ({lowerFirst(closed)})
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
