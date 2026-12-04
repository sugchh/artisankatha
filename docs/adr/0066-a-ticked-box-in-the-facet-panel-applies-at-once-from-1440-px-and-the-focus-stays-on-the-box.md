---
status: accepted
---

# A ticked box in the facet panel applies at once from 1,440 px, and the focus stays on the box

Since lesson 58 the facet panel beside the cards waits for "Show pieces": a tick does nothing until the shopper presses it, and the press loads the page afresh at the form's spelling. DESIGN.md's Filters section says "A ticked box applies at once and the page keeps its place", and the old store does so once its scripts run (its ADR-164). Lesson 58 left the question open, because the `forms` guide of modern-web-guidance says: "DON'T auto-submit a form when a user changes `<select>`, radio buttons, or checkbox without an explicit submit action."

That rule guards WCAG's 3.2.2 On Input: changing a control must not change the context unless the user was told it would. WCAG counts a new window, a moved focus, and content that changes the page's meaning as changes of context, and says "A change of content is not always a change of context". So a tick may apply at once when nothing but the results changes: the page stays where it stood, the focus stays on the box, and the page's one status says the new count.

From lesson 62:

- From 1,440 px, once the page's scripts run, a tick in the panel asks the router for the address the listing's links write (`panelAddress`, then `filteredAddress`, ADR 0064), with `scroll: false`. The address holds the form's ticked boxes, facet by facet in the boxes' order, read from the form itself: a second tick counts the first even before its page arrives. The server hands over the path and the sort order, and a new filter starts on the first page.
- The panel stays keyed on the state (lesson 58), so the box comes back as a new element. Before the browser paints the new state, an island opens again each "Show 8 more" that stood open and puts the focus on the box the shopper ticked, by its field's name and value, with `preventScroll`.
- "Show pieces" hides while the panel is live: the island marks its element `data-panel-live`, and the button wears `in-data-panel-live:hidden`. The server's HTML has no mark, so the button works until the scripts run, and without them.
- The toolbar's count stays the page's one status (lesson 53), so a screen reader hears "9 pieces" after a tick. No live region is added.
- The island, `facet-panel-live.tsx`, wraps the keyed panel, so it lives through each redraw. It reaches `lib/listing.ts` and `lib/media-query.ts`, which Sort's island already brings, and no Base UI.

## The old tests

- `listing.spec.ts`'s case "from 1440px the facet panel applies a ticked box at once" comes in. Its craft lines wait for slice 27 in a case of their own, and the price group stands in for the craft group's disabled box. Two lines of lesson 58's own case join it: 14 item types in the form, 6 in the accessibility tree. Lesson 58's case "from 1440px the panel stands beside the cards, and Show pieces filters" gives way, since its "Show pieces" now hides. The case without scripts still presses "Show pieces". `CONSTRAINTS.md`'s cases that wait stay at 111: one comes in, and the craft's lines wait.
- The store's own: three cases in `lib/listing.test.ts` for `panelAddress`, the island's server markup in `facet-panel-live.test.tsx`, the island in `client-islands.test.ts`, and a browser case for a tick by keyboard that keeps the page where it stood.

## Considered options

- The old store's way: the Filters pill's island listens to the form's `change` and submits the form through `next/form`. Here the form is plain HTML, so a submit loads the page afresh, and it writes the form's spelling, which ADR 0064 left behind. The pill's island is about the pill and its sheet, so the panel's behaviour gets its own island beside the panel.
- Keep the panel's nodes and drop its key, so the focus never leaves the box. Then the island must set each box's tick to the address's after each move, as the key does today. A "Show 8 more" closes anyway when its last applied value is unticked, and the focus on a box inside it is lost, so the focus needs restoring in any case. One path for all of it is simpler.
- Keep "Show pieces" beside the live boxes. It would press for nothing, and DESIGN.md keeps it for the form without scripts.
- A count of pending ticks, or a busy mark on the cards while the next page loads. The box shows its tick at once, and the count follows within the router's answer. Lesson 62's Issue has it.

## Consequences

- A tick is a client-side navigation: the Back button undoes it, one tick at a time.
- Below 1,440 px nothing changes: the pill opens the sheet, and its ticks wait for its button (ADR 0064).
- Two quick ticks ask for two pages. The page ends on both ticks, with the focus on the second box (rehearsed on 4 December 2026).
