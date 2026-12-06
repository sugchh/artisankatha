---
status: accepted
---

# A row of pieces shows every piece at every width

The old store draws "Similar pieces" and the not-found page's "Just in at the stall" as one row: two cards on a phone, three from 640 px and four from 1,024 px. The server sends all four, and CSS hides the third below 640 px and the fourth below 1,024 px, so a shopper on a phone never sees two of the pieces. Lesson 69 brought that row for "Similar pieces", and lesson 70 for the not-found page.

On 6 December 2026, at about 15:15 IST, the owner chose to show all the pieces at every width, not the old store's model, and to apply it to both rows.

- `PieceGrid` takes `layout="four"`: one row of four from 768 px and no cell hidden, with photograph `sizes` for its widths. Below 768 px it is two across, and three from 640 px (the owner's second ask, below).
- "Similar pieces" and Just in's row on the not-found page use it. `oneRow`, the hiding classes, goes.
- Four from 768 px, not 640 px: at 640 px four cards would be about 135 px wide, smaller than a phone's card. From 768 px they are about 160 px, a phone's size, and grow from there.
- A row of three, which "Similar pieces" shows from three, fills three of a laptop's four places, and on a phone puts its third card on a second line.
- The same day, at about 15:50 IST, the owner asked for four in a row from 768 px for every "Just in" and for "Similar pieces", and three in a row from 640 to 767 px. So `four` is two across below 640 px, three from 640 px and four from 768 px, and a row of four puts its fourth card alone on a second line from 640 to 767 px. The home's "Just in at the stall" (six pieces) uses `four` too, so it turns four across at 768 px, not 1,024 px; its fifth and sixth show only where its rows are three across, from 640 to 767 px. The photographs ask for `(min-width: 90rem) 310px, (min-width: 48rem) 22vw, (min-width: 40rem) 30vw, 44vw`.
- The photographs keep their fetch: "Similar pieces" lazy, as the row is below every first screen; the not-found row's first two `low` and the other two lazy, which on a phone are below the first screen (lesson 70).

## Considered options

- Every piece at every width, four across from 768 px, chosen.
- Four across from 640 px. Rejected: cards smaller than a phone's from 640 to 767 px.
- The old store's one row, with the third and fourth cards hidden by width. The owner rejected it: a shopper on a phone never saw half the row.

## Consequences

- A phone's row is about one card row taller, around 250 px more to scroll at the end of a piece's page and of the not-found page.
- A phone fetches four photographs where it fetched two. Each is about 10 to 20 KB at `w=384`, and they wait until they near the screen.
- `home.spec.ts`, brought whole from the old repo in lesson 45, counted six cards three across at 768 px. It counts four, four across, now: the old count pinned the old layout, and this ADR is the reason for the change.
- The old store's tests for these rows, when they come (slice 28's `product-page.test.tsx`, the old `shell.spec.ts` case), count two cards on a phone. They pin the old layout, and this ADR changes those counts.
