---
status: accepted
---

# Every photograph of a piece is drawn at 4:5

A card, the bag, an order's lines and the home's plate drew a piece at 4:5. A piece's own page drew it square (ADR 0070), and so did Shop by type. On 25 December 2026 the owner asked for one aspect ratio "throughout", the piece's page included, and for the crafts' photographs to stay as they are.

4:5 is the shape most places had already, and the shape the owner will retake the photographs in (ADR 0169).

## What a shopper sees

| Where                                                    | Before                | Now                     |
| -------------------------------------------------------- | --------------------- | ----------------------- |
| A piece's page, the photograph                           | square                | 4:5                     |
| Shop by type, in the row and under All types             | 56 px square, then 64 | 56 by 70, then 64 by 80 |
| The confirmation's leaning photographs, inside the frame | 142 by 182            | 144 by 180              |
| Cards, thumbnails, the bag, orders, the plate, About     | 4:5                   | the same                |
| The lightbox                                             | each in its own shape | the same                |
| A craft's photographs, wherever they stand               | square or 4:3         | the same                |

- On a phone a piece's photograph takes the page's column, so it is a quarter taller than the square was: 438 px and not 350 on a screen of 390 px.
- From 640 to 1,023 px it is no taller than 60 percent of the screen, or 40rem, as the square was, and so a fifth narrower.
- From 1,024 px it fills its half of the page, up to the grid's 24 px gap before the buy column. At 1,440 by 900 a photograph alone is 644 by 805 px, and one beside the thumbnails 558 by 698. It starts 278 px down the page, so its foot is under the first screen, while the name, the price and Add to bag stay beside it.

## How it is built

- The gallery's slide takes the theme's `aspect-piece`, as a card does. A tile of Shop by type, whose box is `TILE_PHOTO` now, has its height written out instead: in the tile's column a box with an aspect ratio alone grew 5 px once a photograph at 3:4 loaded.
- The band's cap on the height is a width on the gallery's block, `calc(min(60svh,40rem)*4/5)`. From 1,024 px the block has none.
- The gallery's `sizes` still names the widest the box can be, and not the band's capped width. A photograph at 3:2 is drawn 1.9 times as wide as its 4:5 box, so a smaller file would show soft. The browser picks the files it picked for the square.
- A dot under the gallery carries 20 px of scroll margin. With the text at twice its size a phone's buy bar is 305 px tall where the page keeps 216 px for it (ADR 0080), so the browser stops a focused control up to 57 px behind the bar. A 44 px control still shows there, and a dot, half as tall, didn't: over the square it had shown by 9 px.
- A marked tile's ring stands inside its box, so the photograph in it is 46 by 60 px, a hair off 4:5. Marking a tile still moves nothing.

## Considered options

- 4:5 everywhere, chosen.
- A square everywhere. It would change every card, the bag, the orders, the plate and About, and shows two thirds of a 2:3 photograph where 4:5 shows five sixths.
- 4:5 on the piece's page, no taller than 65 percent of the screen. Built first, so that a laptop's first screen showed the photograph whole. It left up to 200 px empty before the buy column, and the owner turned it down: "i wan the image to fill and take up half the space, it should not keep an empty space".
- Four other layouts of the piece's page, all at 4:5, prototyped on the real page and drawn at five screen sizes from 390 to 1,920 px. The photograph beside the buy column from 640 px, not from 1,024 px alone, which fills a tablet's empty side. The photograph against the header and the screen's edge, at half the screen. The photograph as tall as the screen has room for, with the buy column moved in beside it. And the photographs at 7 of the 12 columns, the others in pairs under the first. The owner looked at each and kept the page as it is: "Keep it as now". So from 640 to 1,023 px the space at the photograph's right stays.
- New files cropped to 4:5. The originals would lose their edges for good, and the lightbox shows them whole.

## Consequences

- This replaces ADR 0070's square, for the gallery and for a piece with no photograph. The photograph runs past a laptop's first screen again, as it did when the owner found the page "extremely big and odd", but it is 112 px narrower than then and has no khadi bands. The rest of that record stands: the crop round the middle, the 6 columns, the band's 60 percent and the lightbox.
- The live store served 125 photographs on 25 December 2026: 53 at 2:3, 26 at 3:2, 16 square, 13 at 3:4, 11 at 4:5 and 6 of other shapes. An upright one shows more of itself on its page than in the square. A landscape one shows less, 53 percent of a 3:2 photograph's width where the square showed 67. Its card has always cut it so.
- Pieces that fill a landscape photograph lose their ends on their own page too: the Dokra set of four musicians, the five dancers, the palanquin's bearers and the boat with three musicians most of all. View larger shows them whole. Retaking those first at 4:5 mends the page and the card at once.
- The row of Shop by type is 14 px taller on a phone and 16 px from 768 px, and the page under it starts that much lower.
- An order email's photograph keeps its own shape, since a mail app can't crop it (ADR 0139). Admin's own small squares stay.
- The cases that held a square hold 4:5: the gallery's wells and its empty well (`piece-gallery.test.tsx`), a slide's name (`photograph.test.tsx`), and in the browser the gallery at 639 px, from 640 to 767 px, with one photograph and beside the buy column (`product.spec.ts`), and the row's tiles at each width (`type-rail.spec.ts`).
