import { pieceNoun } from "@artisankatha/shared"
import Link from "next/link"

import { craftCrumb } from "@/components/layout/navigation"
import { pillLink } from "@/components/ui/button-variants"
import type { CraftRow } from "@/lib/crafts"
import { cn } from "@/lib/utils"

/**
 * The crafts as pills (DESIGN.md, Search page), in the rows' order, most sold first: each the
 * craft's name with how many of its pieces are for sale in dust, "Kantha 35", and a link to its
 * page. The search page shows them before a search, and on a phone under a search with no match.
 */
export function CraftPills({ rows, className }: { rows: readonly CraftRow[]; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-3", className)}>
      {rows.map(({ craft, count }) => (
        <li key={craft.handle} className="max-w-full">
          <Link href={{ pathname: craftCrumb(craft).path }} className={pillLink}>
            {craft.name}
            <span className="text-small text-dust">
              {count}
              <span className="sr-only"> {pieceNoun(count)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
