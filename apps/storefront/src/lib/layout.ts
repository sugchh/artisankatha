/** The page's column: one width and one set of margins for the header, each page and the footer. */
export const pageContainer = "mx-auto box-content max-w-page px-5 md:px-8 lg:px-10 xl:px-16"

/**
 * The frame of a page that opens with its trail: its space under the header and over the footer.
 */
export const pageFrame = `${pageContainer} pt-4 pb-12 lg:pt-6`

/**
 * A section headed at its left: from 1,024 px its h2 in columns 1 to 4 and its words in columns 5
 * to 12 beside it, and below that the h2 over its words. Help's and About's.
 */
export const headedSection = "lg:grid lg:grid-cols-12 lg:gap-x-6"
export const sectionHeadingCell = "lg:col-span-4"
export const sectionWordsCell = "lg:col-start-5 lg:col-end-13 lg:mt-0"

/** The capitals over a group of links: the footer's columns and the policy menu's. */
export const groupLabel = "text-label text-dust uppercase"

// The "or" between Continue with Google and the email form on Sign in and Register (ADR 0134): its
// words in Small dust, centred between two 1 px jute rules, which keep 24 px each when the words
// wrap at enlarged text.
export const orRule =
  "flex items-center gap-4 text-center text-small text-dust before:min-w-6 before:flex-1 before:border-t-1 before:border-jute after:min-w-6 after:flex-1 after:border-t-1 after:border-jute"

/**
 * The header and the footer under a phone's search start, which covers the screen
 * (search-page.tsx): invisible, so neither the focus nor a screen reader meets them, and in their
 * boxes, so nothing moves. The layout is one for every page and can't know the page, so they read
 * the start's marker through the body. Next.js keeps a page the shopper left in the document with
 * `display: none` on it, and that one doesn't count. While a search waits the loader takes the
 * start's place, and the header comes back.
 */
export const UNDER_SEARCH_START =
  "max-md:group-[:has([data-search-start]:not([style*=none])):not(:has([data-searching]))]/page:invisible"

/**
 * The footer while another search waits on the search page: invisible, so the loader stands alone
 * from the end of the results too (page-loader.tsx, SearchLoader). Outside `main` React can leave a
 * loader of a page it streamed and never showed.
 */
export const UNDER_SEARCH_LOADER =
  "group-[:has([data-searching]):has(main>[data-search-loader]:not([style*=none]))]/page:invisible"

// The checkout's reduced header, read the same way from the checkout's own marker. Its parts are in
// every page's header, hidden, and take the place of the menu, the search, the account, the bag and
// the navigation while the checkout is the page shown (checkout-links.tsx). The announcement bar
// and the footer give way too. Each is a whole literal, since Tailwind reads the classes as
// written.
export const OFF_CHECKOUT = "group-has-[[data-checkout]:not([style*=none])]/page:hidden"
export const ON_CHECKOUT = "group-has-[[data-checkout]:not([style*=none])]/page:flex"
export const ON_PHONE_CHECKOUT =
  "max-md:group-has-[[data-checkout]:not([style*=none])]/page:inline-flex"

// The hold bar's place (DESIGN.md, Hold bar; ADR 0137): the root layout draws this slot at the top of
// every page, above the header, and the checkout's island draws the counting bar into it while a
// payment hold runs. The slot takes no box of its own, so the bar sticks to the top of the screen
// for the whole page. When Next keeps the checkout hidden after the shopper leaves, React hides the
// bar with it, as a portal of the hidden page. A plain string, since a value that a "use client"
// module exports is a client reference on the server.
export const HOLD_BAR_SLOT = "hold-bar"

/** An error page is calm, so the announcement bar gives way to it. */
export const OFF_ERROR_PAGE = "group-has-[[data-route-error]:not([style*=none])]/page:hidden"

/**
 * A header icon's place: a 44 px box. The account holds it empty while the session is read. With the
 * text enlarged it grows no wider than a fifth of the screen, so a phone's four stand side by side.
 */
export const headerIconPlace = "inline-flex h-11 w-[min(2.75rem,20vw)] shrink-0"

/** A header icon: a 44 px plain circle round a 24 px kajal icon, khadi under the pointer. */
export const headerIcon = `${headerIconPlace} items-center justify-center rounded-pill border border-transparent text-kajal no-underline transition-colors hover:bg-khadi active:bg-khadi`

// A row of a list of facts: its term in dust in a 120 px column, and its value beside it in the
// rest of the row. The value goes under its term once the row can't give it 120 px, as with the
// text enlarged on a phone, and a word or an address wider than its room breaks. The seller's
// details on Help and on a piece's page.
export const factRow = "flex flex-wrap"
export const factTerm = "basis-30 text-dust"
export const factValue = "min-w-0 grow basis-30 wrap-anywhere text-kajal"

// A link set in a line of text, 44 px tall to the pointer while its line keeps its height: padding
// above and below, taken back by a negative margin. tallLink in Body or Lead, tallSmallLink in Small.
export const tallLink = "-my-2.5 inline-block py-2.5"
export const tallSmallLink = "-my-3.5 inline-block py-3.5"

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

/**
 * A card on the account's pages (an order, a saved address, a way to sign in): a 1 px jute edge on
 * cotton.
 */
export const card = "rounded-md border-1 border-jute bg-cotton p-5 md:px-6"

/**
 * A form's end with a Cancel: below 768 px the main button across the form and Cancel centred 12 px
 * under it; from 768 px Cancel 8 px after it on its row. An address's form and Change password.
 */
export const formEnd = "flex flex-col items-center gap-3 md:flex-row md:gap-2"

/** A checkbox with its words, the whole 44 px row the target: an address's default box. */
export const checkRow = "flex min-h-11 cursor-pointer items-center gap-3 text-body text-kajal"
