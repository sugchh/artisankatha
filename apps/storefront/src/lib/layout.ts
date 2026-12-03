/** The page's column: one width and one set of margins for the header, each page and the footer. */
export const pageContainer = "mx-auto box-content max-w-page px-5 md:px-8 lg:px-10 xl:px-16"

/** A header icon's place: a 44 px box. The account holds it empty while the session is read. */
export const headerIconPlace = "inline-flex size-11 shrink-0"

/** A header icon: a 44 px plain circle round a 24 px kajal icon, khadi under the pointer. */
export const headerIcon = `${headerIconPlace} items-center justify-center rounded-pill border border-transparent text-kajal no-underline transition-colors hover:bg-khadi active:bg-khadi`

/**
 * Two controls side by side in a phone's row, half the row each, as the toolbar's Filters and Sort.
 * A cell is never narrower than 8rem or a third of the row, so with the text enlarged the two
 * take a row each before their words are cut.
 */
export const phonePairs = "grid-cols-[repeat(auto-fill,minmax(min(max(8rem,34%),100%),1fr))]"
