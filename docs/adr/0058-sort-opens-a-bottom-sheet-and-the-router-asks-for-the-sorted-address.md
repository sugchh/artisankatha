---
status: accepted
---

# Sort opens a bottom sheet, and the router asks for the sorted address

Since lesson 53 a listing is one GET form, and Sort is a disclosure of three radios over a "Sort" button (ADR 0057). A sort loads the page afresh: the keyboard's focus starts from the top, and a screen reader hears nothing that names the new order. The old store's Sort applies the moment a sort order is chosen, from a bottom sheet below 1,440 px and a menu from it.

From lesson 54:

- The server still writes the disclosure. Once the page's scripts run, `components/listing/sort-control.tsx` draws a button in its place, with the same classes and words, so nothing moves. Until then, and without scripts, the disclosure works as in lesson 53.
- The button opens the sort sheet, `components/listing/sort-picker.tsx`: the Sheet's new bottom side, titled "Sort", with a plain Close and the three sort orders as 56 px rows (`DESIGN.md`, Sort). The module is fetched when a shopper first reaches for the button, as the phone menu's drawer is, so it is in no page's first load.
- A row is a button with `aria-pressed`, not a radio, as in the old store: an arrow key on a radio chooses it, and choosing closes the sheet and sorts.
- Choosing a sort order asks Next.js's router for the address the form would send: `lib/listing.ts`'s `sortedAddress` reads the form's fields with `FormData`, puts the new sort order in, and keeps every other field.
- The address starts from the listing's path, which the server hands to `Sort` as a prop: the same `page.path` as the form's action. It never comes from `form.action`, a URL the browser resolves. Resolving can turn a path such as `/shop/../..//x` into `//x`, which the router would read as another site. Today a category's handle can't hold that, and the prop keeps it so without leaning on the handle's check in another file (the lesson's security pass). `router.push` is called with `scroll: false`, so the page keeps its place and the focus goes back to the pill. A hidden `sort` field keeps the sort order for the filters' later submits.
- The sheet's module holds the router, not the island. A test that draws a page on the server has no router, and `useRouter` throws without one.
- The tab's title names a sort order other than the newest first: "All pieces, sorted by price, low to high". The canonical already points at the bare path, so search engines keep "All pieces".
- The count's status names the sort order for a screen reader: "73 pieces, newest first", where the eye reads "73 pieces" and the order on the pill. The status stays the same element when a sort changes the page (measured), so a screen reader reads the new words out. This is the `dynamic-sort` guide's one status that names the result.
- The theme gains `--focus-line` and `--focus-halo`, and a `focus-open` utility: the pill wears the focus ring while its sheet is open. The button table gains the plain look, for the sheet's Close.

## Why the status, and not the title alone

The owner first chose the title, because Next.js's route announcer reads the new title after a client navigation. Measured on a production build of Next.js 16.4.6, it doesn't here: during the update the old `<title>` leaves the document for about 3 ms, the announcer runs in that gap, finds no title, and reads the h1, "All pieces". The new title arrives 3 ms later and is not read. The owner then chose to keep the title and name the sort order in the count's status as well.

## The slice is three lessons

The menu from 1,440 px is shadcn's Dropdown Menu, with a width query that picks the menu or the sheet. It comes in lesson 55, with the old journey "from 1440px Sort is a menu under its pill". Until then the sheet opens at every width.

## The old tests

- `tests/e2e/browse/listing.spec.ts`: "a sort reorders the listing the moment it is chosen" runs, word for word. The menu's journey waits for lesson 55.
- The store's own case of lesson 53 that sorted through the list is now "a sort keeps the page, names the sort order in the title, and holds over the listing's pages". Its check of the list at twice the text's size is a case of its own, on a page whose scripts never arrive.
- Four lines of the store's own page tests pin the count's status. Each now holds the status's hidden words too. The old `listing-page.test.tsx`, which comes with round 3's catalogue answer, pins the status as the count alone: that line changes then, under this ADR.
- `CONSTRAINTS.md` counts 112 cases that wait, where it counted 113.

## Considered options

- The router in the pill, chosen by the owner: a few lines, and no new code in the shop's first load.
- Next.js's `<Form>`, as in the old store. Measured in lesson 53, the shop's own JavaScript went from 147.3 KB to 154.2 KB in a row of 155 KB, because `next/image`'s code came twice.
- `form.requestSubmit()` from the pill, as the old store does with `<Form>`. With a plain form that is a full page load.
- The title alone, with an Issue. A screen reader would hear "All pieces" after a sort.
- A second hidden status in the pill. The old tests look the page's status up with `getByRole("status")` inside `main`, and two would break that lookup.

## Consequences

- Until the RSC answer arrives, the page shows the old order with no sign that a sort is on its way. On a slow line that can be a second or more (the Issue).
- The sheet opens at every width until lesson 55, where the old store opens a menu from 1,440 px.
- Next.js's announcer reads the h1 after a sort, and the status speaks after it. A page turn may meet the same gap: not measured yet (the Issue).
