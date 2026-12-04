---
status: accepted
---

# The filters are checkboxes in the listing's form, beside the cards from 1,440 px, and a value no piece holds gets no box

Since lesson 57 the address filters a listing, and the listing's answer counts each value (ADR 0061). Nothing on the page showed a filter: the listing's form kept the address's filters as hidden fields, so a sort kept them. The old store draws the facets as checkbox rows with their counts (DESIGN.md, Filters).

From lesson 58:

- `panelFacets` in `lib/listing.ts` turns the answer's facets into the panel's groups: Item type, then Price. A group is drawn when it has two values or more, or when one of its values is applied. It shows six values and keeps the rest behind "Show 8 more", a native `<details>`. A value with no pieces stays, disabled, with its 0, unless it is applied: a disabled box sends nothing, so its filter would drop without the shopper unticking it. These are the old store's rules.
- The panel is a box for each value, a field of the listing's GET form, and "Show pieces" submits the form. So the filters work without a script, as Sort does (ADR 0057). The boxes take the hidden fields' place.
- The panel shows from twelve pieces, and while a box applies a filter, as in the old store. A listing of fewer pieces shows no filters, and its toolbar is the count and Sort, as before.
- From 1,440 px the form is a grid of twelve columns: the panel in the first three, beside the toolbar and the cards in the other nine. The cards stay four across, 227 px each, and the grid's `sizes` says so, so the browser picks a smaller photograph.
- Below 1,440 px the panel hides behind the Filters pill, beside Sort. The pill is a native disclosure with nothing inside it: a `facet-panel` rule in `theme.css` shows the panel under the toolbar while the form holds an open pill (`:has()`). On a phone the two pills share the row above the count, half each, or take a row each once Sort's words can't show whole in half of it (below).
- The panel is a `<search>` element named Filters, the landmark for filtering controls. The old store's panel is an `<aside>` named Filters. The element changes, and the name stays, so the old journeys find the panel by its `data-facet-panel` attribute and by its name.
- The panel is drawn afresh for each state of the address (a React `key`). A checkbox keeps its tick in the browser when the router moves to another state, as after a sort and the Back button, so a panel drawn once could show a filter that the address no longer applies.

## A value the answer doesn't list gets no box

An address can name a value that no piece in the listing holds: a hand-written link, or an item type whose last piece sold. The old store draws it as a checked box at 0, labelled from the address itself ("Basket" from `?type=basket`), so the shopper can untick it.

The owner chose, on 4 December 2026, that such a value gets no box. Every word on the panel comes from the answer, the names Medusa holds, so no link can print words of its own in the panel (the rule of lesson 57 on the security page). The address's values still reach the page links and the panel's `key`, encoded, as since lesson 57. The value matches no piece, so the listing is the same with it or without it. The next "Show pieces" drops it, since the form has no field for it. The Filters pill counts only the values that have a box.

The old test "keeps an applied value the answer no longer lists, at a count of zero" says the opposite. `lib/listing.test.ts` has its case the other way round, under this ADR.

## The pills on a phone

In half of a 360 px phone's row, 155 px, Sort's words don't fit on one line, for any order. Lesson 58's first draft set the two pills in a grid of two cells, and a pill wrapped its words: "Sort Newest" grew to 71 px tall, and "Sort Price, high to low" to 129 px, a round blob. The owner saw it on their phone.

The owner chose, on 4 December 2026, that a pill keeps its words on one line, and that the two take a row each once Sort's words can't show whole in half the row. The order stays on the pill, as `DESIGN.md` asks. The row is a wrapping flex row: on a phone each pill starts at half the row (`flex-basis`), grows to fill its line, and is never narrower than its words (`min-width: fit-content`). A pill that can't fit in half moves to a line of its own and fills it. Its words wrap only when the pill alone is wider than the row, with the text enlarged. A grid can't do this: an `auto-fill` cell takes its width from the grid, never from what it holds.

## The old tests

- Lesson 58's old browser case is "the server writes the filters into the same GET form, whole". Its line for the craft's boxes waits for the crafts (slice 27) in a case of its own, kept word for word. The item type's line stands in for it.
- The old journey of a filter with the scripts off asks for the chip that removes it, which comes in lesson 59, and waits with it. The journeys of the filter sheet and of a tick that applies at once wait for lesson 60.
- The old `lib/listing.test.ts` comes whole with slice 28 (ADR 0052). Its panel cases come now, over the store's two facets.
- So `CONSTRAINTS.md`'s count of cases that wait doesn't change: one case runs, and one waits for slice 27.

## Considered options

- No box for a value no piece holds, chosen by the owner.
- On a phone, the pills half the row each, or a row each, chosen by the owner.
- "Sort" alone on a phone, the order kept for a screen reader and in the sheet. Both pills stay half the row at one height, but the pill no longer shows the order.
- The old store's row, labelled from the address. It lets a link print a word of its choosing in the panel, as text.
- A box labelled with the name another piece in the stall holds for that key. It helps only with a hand-edited path, such as `?type=saree` on Home and living, and costs a second lookup.
- `<aside aria-label="Filters">`, the old store's landmark. `<search>` names what the panel is for, and it is Baseline Widely available: in every major browser since October 2023.
- The panel's `<search>` round both the pills and the panel. The two sit in different cells of the grid from 1,440 px, and a wrapper with `display: contents` drops its landmark in some browsers.
- One `<search>` round the whole form. The form holds the cards and the pages too, which are not filters.

## Consequences

- With the page's scripts on, "Show pieces" loads the page afresh, as a plain form does. Lesson 60 sends it through the router, opens a filter sheet from the pill below 1,440 px, and applies a tick at once from 1,440 px.
- The panel's boxes are fields of the form, so a sort sends every ticked box, even one the shopper ticked without "Show pieces". The old store does the same.
- No page has a script more: the panel, its groups and the pill are drawn on the server.
