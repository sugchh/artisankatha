---
status: accepted
---

# Piece cards stand five across from 1,024 px, and four beside the facet panel

Listings turned four across at 1,024 px (the old store's ADR-243), and so did the home's "Just in at the stall", from 768 px (ADR 0073). A card was 218 px wide at 1,024 px and grew to 310 px. On 24 December 2026 the owner said the photographs looked too big from 1,024 px up, saw the choices drawn at size, and chose five across.

## What a shopper sees

| Where                                                                                 | Below 1,024 px | 1,024 to 1,439 px | From 1,440 px                                          |
| ------------------------------------------------------------------------------------- | -------------- | ----------------- | ------------------------------------------------------ |
| The home's "Just in at the stall"                                                     | as before      | five in one row   | five in one row                                        |
| All pieces, each kind of piece, a craft's pieces, an arrival batch, a search's pieces | as before      | five              | four beside the facet panel, and five where none shows |

- A card is about 170 px wide at 1,024 px and grows to 243 px, or is 227 px beside the panel.
- The panel shows from twelve pieces, or while a filter is applied (ADR 0062). A shorter listing has none, so it keeps five at the widest too.
- A listing's page still holds 24 pieces, so its last row holds four of five places.
- "Just in" still holds six pieces. The fifth shows from 640 to 767 px, where its rows are three across, and again from 1,024 px. The sixth shows only from 640 to 767 px.
- Four across stays for "Similar pieces", for "Just in" on the empty bag and the not-found page, for "Newest pieces" under filters that match nothing, and for a post's "Pieces in this post" when the Blog comes. The owner was told of the first two and didn't object. The last two were not put to them.

## How it is built

- `PieceGrid` has a third layout, `five`, for the home's row: `four` with a fifth column from 1,024 px. The listing's own, `grid`, turns five across there. `besidePanel` brings any of the three to four across from 1,440 px. One record holds each layout's columns and widths.
- `sizes` gives the card's width from 1,024 px as `calc(20vw - 35px)`, a fifth of the screen less the card's share of the margins and gaps. Next.js reads the smallest bare `vw` in `sizes` to decide which files to list, and doesn't read one inside a `calc`. A bare `17vw` would have added a smaller file to every card's list.
- The fifth photograph of a first row stays lazy. It ends a laptop's first row, but on a phone it stands in the third, where fetching it at once would take the connection from the first screen's own.

## Considered options

- Five across, chosen.
- Four across, as before. The owner found the photographs too big.
- Five beside the panel too. A card there would be about 176 px wide on the widest screen, where the same listing gives it 221 px at 1,280 px.

## Consequences

- This replaces ADR 0073's four across for the home's "Just in" from 1,024 px, and ADR 0062's "the cards stay four across" where no panel stands beside them. The rest of each stands.
- The live store makes no picture narrower than 480 px (ADR 0115), so smaller cards save little download. No speed was measured for this change beyond the check's own budget.
- Listings are about a quarter shorter from 1,024 px. Back from a search stops short when the results it leaves are shorter than the place it goes back to (ADR 0165), and a short result is now shorter still: the seed's ten pieces for "Dhokra" scroll 1,169 px at 1,280 px, where they scrolled 1,775 px. So the browser case of Back from a search goes back to 1,000 px and not 1,400 px, where it stopped 186 px short.
- The browser cases that counted four across at 1,280 px count five: the home's, the shop's, a craft's and a search's. The shop's widths gain 1,023, 1,024, 1,439 and 1,440 px, and a search with no panel is held to five at 1,440 px. "Newest pieces" is held to four. The unit cases that change are Just in's columns and its hidden cards (`sections.test.tsx`), and the shop's with its filters and under twelve pieces (`shop/page.test.tsx`).
