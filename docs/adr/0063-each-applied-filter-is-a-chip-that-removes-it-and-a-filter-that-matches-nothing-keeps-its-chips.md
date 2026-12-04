---
status: accepted
---

# Each applied filter is a chip that removes it, and a filter that matches nothing keeps its chips

Since lesson 58 a listing draws its filters as checkboxes, and a ticked box is the only sign that a filter applies. Below 1,440 px the boxes wait behind the Filters pill, so a phone shows the number on the pill and nothing else. An address whose filters match nothing, such as `/shop?type=diary&price=10000-and-over`, says "No pieces here right now": the words for a stall with nothing in it, with no way back to the filters. The old store shows each applied value as a chip above the cards, ends the row with "Clear all filters", and gives a filtered result with no pieces an empty state of its own.

From lesson 59:

- Each value the panel ticks is a chip above the cards: a haldi-soft pill in a kajal edge, the value's name at 700 and a 16 px x (DESIGN.md, Filter pill). The chip is a link to the listing without that value. The link keeps the sort and every other applied value, and goes back to the first page. A screen reader reads it as "Remove filter: Diary".
- A chip's name is the one the answer gives the value, and only a value with a box gets a chip, as ADR 0062 rules for the panel. The chips come in the boxes' order, not the address's: item types with the most pieces first, then the bands in price order.
- "Clear all filters" ends the row of chips. It drops every filter and the page, and keeps the sort.
- The count, then the chips, then the Filters and Sort pills, in reading order. Below 1,440 px the pills still sit above the count on the screen (ADR 0062).
- A listing whose address applies a filter and that has no piece to show keeps its form: the count, "0 pieces", the chips, the panel and Sort. In the cards' place an empty state says "No pieces match these filters", "Remove a filter above, or clear them all.", and "Clear all filters" as an outline button. The row of chips leaves its own "Clear all filters" out, so the action shows once. When no value the address names gets a chip, the sentence is "Clear the filters to see every piece."
- "No pieces here right now" stays for a listing with no filter and no piece.
- Every link the listing draws spells only the values the answer lists: the chips, "Clear all filters", the page links, and the panel's `key`. Leaving such a value out never changes which pieces show, since no piece holds it. Lesson 58's Issue, item 1, asked for the `key`.
- Gifts under ₹1,000 joins the navigation, after the four kinds, as the old row ends with it. Its link is the shop with the lowest band, `/shop?price=under-1000`, and `currentNavItem` marks it over New in.

## The old tests

- `current-nav.test.ts`'s case for Gifts under ₹1,000 comes in, and so does the browser case "with the page's scripts off, the filters are a form whose Show pieces filters": it presses "Show pieces" and finds the chip. `CONSTRAINTS.md`'s cases that wait go from 114 to 112.
- The old `listing-page.test.tsx` holds the chips' unit cases. It comes whole in round 3 (ADR 0052). Its case "keeps the chips on an empty filtered result" keeps a box and a chip for a value the answer no longer lists, and comes turned round under ADR 0062.
- The store's own: three cases in `lib/listing.test.ts`, four new in the shop's page test and one widened to check the links, and one browser case at both widths that removes a chip, reaches the empty result and clears it.

## Considered options

- The chips in the address's order, as the old store has them. Its chip looks a value's name up in the answer and falls back to the address when the answer lacks it. In the boxes' order, a chip is a box that the panel ticks, so it needs no lookup and no fallback.
- The old empty result's row of the newest pieces under the empty state. It needs the grid's one-row form (the old ADR-263), which comes with a piece page's similar pieces. Lesson 59's Issue has it.
- The empty state alone in place of the form, as the page draws it today. The shopper then has no box to untick and no chip to press.

## Consequences

- A filtered listing with no piece now answers with the listing's form and its panel, where it drew one empty panel.
- A link can still name a value no piece holds. The listing draws no word of it, and the next press on any of its links drops it. Next.js itself still copies the whole address into the page's data for its router, as JSON it escapes, so the rule covers what the listing draws and not that copy.
- The header's row holds six items. Until 1,024 px it is a strip that scrolls sideways when it has no room (ADR 0056).
