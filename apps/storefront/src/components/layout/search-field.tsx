import { CATALOG_QUERY_MAX } from "@artisankatha/shared"
import { SearchIcon } from "lucide-react"
import { Suspense, type ComponentProps } from "react"

import { SEARCH_THE_STALL, searchHint } from "@/lib/copy"
import { readPieceCount } from "@/lib/data/pieces"
import { cn } from "@/lib/utils"

// A phone's keyboard shows Search on its Enter key, and leaves the words as they are typed:
// "Dhokra" is no misspelt "Dhaka".
const INPUT = {
  type: "search",
  name: "q",
  enterKeyHint: "search",
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "none",
  spellCheck: false,
  maxLength: CATALOG_QUERY_MAX,
} as const satisfies ComponentProps<"input">

/**
 * 44 px in the header; 48 px on the search page, 52 px from 1,024 px; 52 px on the not-found page.
 */
const HEIGHTS = { header: "min-h-11", page: "min-h-12 lg:min-h-13", tall: "min-h-13" } as const

type FieldProps = Readonly<{
  id: string
  height: keyof typeof HEIGHTS
  className?: string
}>

/**
 * The search field (DESIGN.md, Header and Search page): a cotton pill in a sutli edge with a 20 px
 * dust icon 12 px before its words, named "Search the stall" for a screen reader. It is a native
 * input named q. Its form is Next.js's, a plain GET form until the store's scripts run and one that
 * changes the page in place from then on (ADR 0155), so a search works with no script and is an
 * address like any listing's.
 */
export function SearchField({
  id,
  height,
  className,
  children,
  ...input
}: FieldProps &
  Pick<ComponentProps<"input">, "placeholder" | "defaultValue" | "autoFocus" | "children">) {
  return (
    <div className={cn("relative", className)}>
      <label htmlFor={id} className="sr-only">
        {SEARCH_THE_STALL}
      </label>
      <SearchIcon
        size={20}
        aria-hidden="true"
        focusable="false"
        className="pointer-events-none absolute top-1/2 left-5 size-5 -translate-y-1/2 text-dust"
      />
      <input
        id={id}
        {...INPUT}
        {...input}
        className={`peer ${HEIGHTS[height]} w-full min-w-0 rounded-pill border border-sutli bg-cotton py-2 pr-5 pl-13 text-body text-kajal transition-[border-color] focus-field placeholder:text-dust hover:border-dust`}
      />
      {children}
    </div>
  )
}

/**
 * What a search finds, for a field with the room to say it: "Search 73 pieces, crafts or
 * districts", with no number while none is known. The header's field never gives one (ADR 0155).
 */
export function stallHint(count: number | null): string {
  return `${searchHint(count)}, crafts or districts`
}

/**
 * The not-found page's field, whose hint counts the stall. The count streams in after the field,
 * and a shopper can be typing by then. A placeholder would draw the input again and lose the word,
 * so the hint is a text of its own over an empty field. Until the count comes it has no number.
 */
export function CountedSearchField(props: FieldProps) {
  return (
    // A placeholder of one space shows nothing, and says when the field is empty.
    <SearchField {...props} placeholder=" ">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-5 left-13 hidden items-center text-dust peer-placeholder-shown:flex"
      >
        <span className="truncate">
          <Suspense fallback={stallHint(null)}>
            <CountedHint />
          </Suspense>
        </span>
      </span>
    </SearchField>
  )
}

/** The hint with the stall's count. Exported for the test, which calls it as the server does. */
export async function CountedHint() {
  return stallHint(await readPieceCount())
}
