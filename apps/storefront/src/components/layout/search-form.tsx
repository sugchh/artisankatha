import { SearchIcon } from "lucide-react"
import Link from "next/link"

import { SearchField } from "@/components/layout/search-field"
import { headerIcon } from "@/lib/layout"
import { SEARCH_PATH } from "@/lib/search"

// Search in the header (DESIGN.md, Header). From 1,024 px the field stands in the row between the
// lockup and the icons. Below that an icon leads to the search page, whose own field takes the
// focus as it opens. There is no search dialog and no list that opens as the shopper types: each
// search is a page, so Back goes where a shopper expects.

/**
 * The header's field. Its words give no count of the stall (ADR 0155). Enter searches, so the form
 * has no button.
 */
export function HeaderSearch() {
  return (
    <search>
      <form action={SEARCH_PATH}>
        <SearchField
          id="site-search"
          height="header"
          placeholder="Search pieces, crafts or districts"
        />
      </form>
    </search>
  )
}

/** The icon below 1,024 px. */
export function SearchLink() {
  return (
    <Link
      href={{ pathname: SEARCH_PATH }}
      aria-label="Search"
      className={`${headerIcon} lg:hidden`}
    >
      <SearchIcon size={24} className="size-6" focusable="false" />
    </Link>
  )
}
