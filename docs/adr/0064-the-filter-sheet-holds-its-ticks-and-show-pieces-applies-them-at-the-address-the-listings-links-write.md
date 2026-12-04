---
status: accepted
---

# The filter sheet holds its ticks, and Show pieces applies them at the address the listing's links write

Since lesson 58 the Filters pill below 1,440 px is a native disclosure: it shows the panel under the toolbar, and "Show pieces" submits the listing's form. That works with no script, but on a phone the panel pushes the cards down the page, and a submit writes the form's fields in their order: `/shop?sort=newest&type=diary`. The listing's own links write the same state as `/shop?type=diary`. Lesson 58's Issue, item 2, asks for one address. The old store opens a bottom sheet once the page's scripts run, holds the shopper's ticks in it, writes them into the panel's boxes, and submits the form.

From lesson 60:

- Once the page's scripts run, the Filters pill is a button that opens the filter sheet: a bottom sheet titled "Filters" with "Close filters", the panel's groups in 48 px rows (one column on a phone, two from 768 px, three from 1,024 px), and a footer with "Clear all filters", while anything is ticked, and "Show pieces" (DESIGN.md, Filters).
- A tick stays in the sheet. "Show pieces" closes it, the focus goes back to the pill, and the router asks for the listing's path with the ticks and the sort order, written by `listingSearch` as every link of the listing is: no `sort=newest`, no `page`, the facets in their order, and each facet's values in the boxes' order. The page keeps its place, as a new sort order does (ADR 0058). Ticks equal to the address's close the sheet and ask for nothing.
- Close, Escape and a press on the scrim drop the ticks. The sheet opens next time on what the address applies.
- The focus starts on the first box that can be ticked. "Clear all filters" leaves with the last tick, so a press on it sends the focus to the first box.
- On a phone the two buttons keep their words on one line, side by side, or a row each once they can't, as Filters and Sort do (ADR 0062).
- The sheet is a module of its own, fetched when a shopper first reaches for the pill (`useOnDemand`, ADR 0040), so it is in no page's first load. It is shadcn's Sheet on Base UI, as Sort's sheet is.
- A window that grows to 1,440 px closes the sheet: the panel beside the cards takes its place.
- The panel's groups move to `facet-group.tsx`, so the panel and the sheet draw the same rows. The panel's box is a field of the form, the sheet's a choice it holds.
- Without scripts nothing changes: the pill is the disclosure, and the form keeps its own spelling.

## The old tests

- `listing.spec.ts`'s case "at 768px the filter sheet opens and closes" comes in, and `client-islands.test.ts`'s case for the filter island. `CONSTRAINTS.md`'s cases that wait go from 112 to 110.
- The old journey "the filter sheet counts what it will show" waits for lesson 61, which brings the count. The old case "from 1440px the facet panel applies a ticked box at once" waits for lesson 62.
- The store's own: three cases in `lib/listing.test.ts` (a tick in the boxes' order, two sets of filters compared, the address), and two browser cases: the sheet's journey at both widths, and its buttons on a phone at twice the text's size. The case of the disclosure that shows the panel under the toolbar gives way to the journey: the case without scripts keeps the disclosure.

## Considered options

- The old store's way: write the ticks into the panel's boxes and submit the form. Through `<form>` with no script of ours the submit loads the page afresh, and it keeps the form's spelling. Through the router it would need the form's fields read back first. The sheet already holds the ticks, and the server hands it the path and the sort order, so it writes the address itself.
- A plain `<dialog>`, as the `dialog` guide of modern-web-guidance asks. Sort's sheet and the phone menu are shadcn's Sheet on Base UI (ADR 0040, ADR 0058), which gives the same focus, Escape and scrim. Two kinds of sheet would look and behave apart.
- The count on the button from this lesson on. It needs a route that counts on the server, and it is lesson 61.

## Consequences

- The Sort pill still writes the form's spelling (`sortedAddress`): a new sort order on `/shop?type=diary` asks for `/shop?type=diary&sort=price_asc`, which `listingSearch` also writes, but "Newest" asks for `?type=diary&sort=newest`. Lesson 60's Issue has it.
- A shopper who unticks a box in the sheet sees the other boxes' counts as the address counts them, not as they would be after the untick. The old sheet does the same. Lesson 61's count says what "Show pieces" will show.
