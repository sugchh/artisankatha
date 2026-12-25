---
status: accepted
---

# Every row of pieces stands five across, and Similar pieces show from one

ADR 0176 took the home's "Just in at the stall" and every listing to five across from 1,024 px, and left the other rows of pieces at four. On 25 December 2026 the owner saw the larger photographs of those rows beside the new ones and asked for five across in all of them. "Similar pieces" showed from three pieces. The owner asked for it to show from one.

## What a shopper sees

Below 1,024 px the rows stay two across, three from 640 px and four from 768 px.

| Row                                                      | 1,024 to 1,439 px | From 1,440 px |
| -------------------------------------------------------- | ----------------- | ------------- |
| "Similar pieces" on a piece's page                       | five              | five          |
| "Just in at the stall" on the not-found page             | five              | five          |
| "Just in at the stall" on the empty bag                  | five              | five          |
| "Newest pieces" under a listing that its filters emptied | five              | four          |

- A card is about 170 px wide at 1,024 px and grows to 243 px, as in the listings. It was 218 px and grew to 310 px.
- Each row holds five pieces where it held four. The fifth shows from 640 to 767 px too, where the rows are three across. It is hidden below 640 px and from 768 to 1,023 px, where it would stand alone on a second line, so a phone still shows four.
- "Newest pieces" is four beside the facet panel, which stands there from 1,440 px because a filter is applied, as the listing itself is.
- "Similar pieces" shows every one of its pieces while it has four or fewer, and no section when it has none. A row of one to four leaves the rest of its places empty, on the left edge like every row.

## How it is built

- `PieceGrid` has two layouts: `grid`, a listing's, and `row`, one row of pieces. `four` goes, and `five` is `row`, since every row is laid out as the home's.
- The grid hides a row's card that has no place, where the home's section passed the classes in. `cellClassName`, which only the home used, goes.
- `ROW_PIECES` is the one count of a row's pieces in the storefront. The backend's `SIMILAR_MAX` goes from 4 to 5.

## Considered options

- Five across in every row, chosen.
- "Similar pieces" from three pieces still, so that a wide row is never nearly empty. The owner preferred one similar piece to none.
- The fifth piece on every width, as ADR 0073 has every piece. On a phone it would stand alone on a third line, and from 768 px on a second.

## Consequences

- This replaces the "four across stays" of ADR 0176, and ADR 0073's "every piece at every width" for the fifth piece, with its "from three". ADR 0123's four newest pieces are five.
- "Pieces in this post" stays as `DESIGN.md` draws it, four across, until the Blog is built.
- Every page's answer carries the not-found page (ADR 0073's row), so every page carries one more card's data, about 0.2 KB gzipped on Sign in's 26 KB. A hidden card's photograph is never fetched, and no page gets more script.
- The unit cases that change are those of the four rows, and the backend's two of how many similar pieces it answers. The browser cases count five from 1,024 px, and the diary's row is held to its layout from 767 to 1,440 px. The old store's case of the not-found page, which waits for slice 70, still counts four and two.
