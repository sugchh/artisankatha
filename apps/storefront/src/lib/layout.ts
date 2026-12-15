/** The page's column: one width and one set of margins for the header, each page and the footer. */
export const pageContainer = "mx-auto box-content max-w-page px-5 md:px-8 lg:px-10 xl:px-16"

/**
 * The header and the footer under a phone's search start, which covers the screen
 * (search-page.tsx): invisible, so neither the focus nor a screen reader meets them, and in their
 * boxes, so nothing moves. The layout is one for every page and can't know the page, so they read
 * the start's marker through the body. Next.js keeps a page the shopper left in the document with
 * `display: none` on it, and that one doesn't count.
 */
export const UNDER_SEARCH_START =
  "max-md:group-has-[[data-search-start]:not([style*=none])]/page:invisible"

/**
 * A header icon's place: a 44 px box. The account holds it empty while the session is read. With the
 * text enlarged it grows no wider than a fifth of the screen, so a phone's four stand side by side.
 */
export const headerIconPlace = "inline-flex h-11 w-[min(2.75rem,20vw)] shrink-0"

/** A header icon: a 44 px plain circle round a 24 px kajal icon, khadi under the pointer. */
export const headerIcon = `${headerIconPlace} items-center justify-center rounded-pill border border-transparent text-kajal no-underline transition-colors hover:bg-khadi active:bg-khadi`

// A panel's side padding on a phone, and a large button's inside one, at 20, 24 and 32 px: the step
// at the default text size, and with the text enlarged no more than the step's share of a 360 px
// screen, so a phone's narrow column keeps for the words the room the padding would double into.
// From 768 px the step stands.
export const phoneInset5 = "max-md:px-[clamp(20px,calc(100vw*20/360),--spacing(5))]"
export const phoneInset6 = "max-md:px-[clamp(24px,calc(100vw*24/360),--spacing(6))]"
export const phoneInset8 = "max-md:px-[clamp(32px,calc(100vw*32/360),--spacing(8))]"

/**
 * A phone's grid of two across: two equal columns while each holds 8rem, as at the default text
 * size from 320 px, and one when it can't, as with the text enlarged. Never more than two, so a
 * lone item takes half the row.
 */
export const phonePairs = "grid-cols-[repeat(auto-fill,minmax(min(max(8rem,34%),100%),1fr))]"

// The summary's columns, on the bag and an order's page. From 1,024 px the main column takes
// columns 1 to 7 of twelve, 24 px apart, and the summary columns 9 to 12; below, the summary
// follows 40 px under. A wrapping flex row draws the columns. With 24 px gaps a column is
// (100% - 16.5rem) / 12, so the main column's basis, seven columns and six gaps, is 7/12 of the row
// less 0.625rem; the gap between them, the eighth column and its two gaps, is 1/12 of the row and
// 1.625rem; and the summary takes the rest. When the summary would be narrower than 16rem, as with
// the text enlarged, the main column's basis grows to the whole row (the shortfall times 999, held
// to the row by its max-width), so the summary goes under it.
export const summaryColumns = "lg:flex lg:flex-wrap lg:gap-x-[calc(100%/12+1.625rem)] lg:gap-y-10"
export const summaryMainColumn =
  "max-w-measure lg:max-w-full lg:min-w-0 lg:flex-[0_1_max(700%/12-0.625rem,(17rem-100%/3)*999)]"
export const summarySideColumn = "mt-10 max-w-measure lg:mt-0 lg:max-w-none lg:min-w-0 lg:flex-1"
