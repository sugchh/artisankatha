// The listing's own rules, as pure functions, so a page reads its catalogue and then calls these.
// The old store's lib/listing.ts holds the rest of them, which come with the filters.

/** A page's number, or a gap between page numbers. */
export type PageItem = number | "gap"

const WINDOW = 7

/**
 * The page numbers to link: every page up to seven. Past seven, the first and the last page, the
 * current page and its neighbours, and a gap where pages are left out.
 */
export function pageWindow(page: number, pageCount: number): PageItem[] {
  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => from + index)
  if (pageCount <= WINDOW) return range(1, pageCount)
  if (page <= 4) return [...range(1, 5), "gap", pageCount]
  if (page >= pageCount - 3) return [1, "gap", ...range(pageCount - 4, pageCount)]
  return [1, "gap", page - 1, page, page + 1, "gap", pageCount]
}

/**
 * Whether a listing has the page its address asks for. The first page always is one, so a listing
 * with no pieces shows its empty state, and any page past the last is an address nobody was given.
 */
export function hasPage({ page, page_count }: Readonly<{ page: number; page_count: number }>) {
  return page === 1 || page <= page_count
}
