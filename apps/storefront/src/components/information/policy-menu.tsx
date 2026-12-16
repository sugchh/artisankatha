import { SUPPORT_HOURS_LINE } from "@artisankatha/shared"
import { ChevronDownIcon } from "lucide-react"
import Link from "next/link"

import { HELP_AND_CONTACT, POLICY_MENU, type NavItem } from "@/components/layout/navigation"
import { flushLink } from "@/components/ui/button-variants"
import { labelStyles, selectStyles } from "@/components/ui/input-styles"
import { groupLabel } from "@/lib/layout"
import { cn } from "@/lib/utils"

// The policy menu (DESIGN.md, Help and the policies): every policy one press from every other. From
// 1,024 px it stands beside the prose, 280 px wide, with a card under it for a shopper who still
// has a question. Below that the same links are in one disclosure drawn as the select field, its
// summary the policy shown. Only one of the two is displayed at any width, so a screen reader meets
// one menu, and neither needs a script. Its label names the landmark rather than heading it, since
// the menu comes before the page's h1.
const ROW =
  "flex min-h-11 items-center rounded-sm px-4 py-2 text-body text-kajal no-underline hover:bg-khadi aria-[current=page]:bg-haldi-soft aria-[current=page]:font-bold"

function PolicyLinks({ current, className }: { current: NavItem; className: string }) {
  return (
    <ul className={className}>
      {POLICY_MENU.map((item) => (
        <li key={item.label}>
          <Link
            href={item.href}
            aria-current={item === current ? "page" : undefined}
            className={ROW}
          >
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  )
}

export function PolicyMenu({ current }: { current: NavItem }) {
  return (
    <>
      <nav aria-labelledby="policies-side" className="hidden w-70 shrink-0 lg:block">
        <p id="policies-side" className={`${groupLabel} px-4`}>
          Policies
        </p>
        <PolicyLinks current={current} className="mt-3 flex flex-col gap-1" />
        <div className="mt-6 rounded-md border border-jute p-5">
          <p className="text-body font-bold text-kajal">Still have a question?</p>
          <p className="mt-1 text-small text-dust">{SUPPORT_HOURS_LINE}</p>
          <Link href={HELP_AND_CONTACT.href} className={flushLink}>
            {HELP_AND_CONTACT.label}
          </Link>
        </div>
      </nav>
      <nav aria-labelledby="policies-select" className="lg:hidden">
        <p id="policies-select" className={labelStyles}>
          Policies
        </p>
        <details className="group mt-2 max-w-100">
          <summary
            className={cn(
              selectStyles,
              "flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden"
            )}
          >
            {current.label}
            <ChevronDownIcon
              size={20}
              className="size-5 shrink-0 group-open:rotate-180"
              aria-hidden="true"
              focusable="false"
            />
          </summary>
          <PolicyLinks
            current={current}
            className="mt-2 flex flex-col rounded-sm border border-sutli bg-cotton p-1"
          />
        </details>
      </nav>
    </>
  )
}
