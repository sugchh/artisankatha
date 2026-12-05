---
status: accepted
---

# A piece's gallery crops its photographs to a square, and the lightbox shows them whole

A piece's gallery showed each photograph whole in a 4:5 khadi well (ADR 0067). On 5 December 2026 the learner found the piece's page "extremely big and odd": at 1,440 by 900 the well was 670 by 838 px with the thumbnails beside it, and 756 by 944 alone, so it ran past the screen's foot. Most of the stall's photographs are 4:3 or square, and none is 4:5, so a landscape photograph sat between two khadi bands 167 px tall. A canvas showed four fixes, and the learner chose C: "if the user wants to see the full image then he'll click it and it will open on a lightbox gallery". They then asked that a piece with one photograph open the lightbox too.

From lesson 66:

- The gallery's photograph fills a square well, cropped round its middle (`object-fit: cover`), at every width. The learner chose the square for a phone too, on 5 December 2026, from the canvas's phone row, where a 4:5 well cropped kept only the middle 60 percent of a landscape photograph. This replaces ADR 0067's "shown whole in its khadi well" for the gallery. The lightbox still shows each photograph whole, and a card still crops it to 4:5.
- From 1,024 px the gallery takes 6 of the 12 columns at every width, where it took 7 from 1,440 px, and the buy column starts at column 7. At 1,440 by 900 a gallery of three is a 558 px square beside the thumbnails' column, and it ends 52 px above the screen's foot, "View larger" included. A photograph alone takes the 644 px the thumbnails leave, and its "View larger" sits at the foot.
- From 640 to 1,023 px the square is no taller than 60 percent of the screen, and no wider than 40rem, at the column's left. That is the old cap on the well's height, kept in the square's shape: the gallery's block, its thumbnails and "View larger" included, takes `max-w-[min(60svh,40rem)]`.
- The gallery's `sizes` follow the square: 558 px (644 alone) from 1,440 px, half the screen less the margins from 1,024 px, 40rem from 640 px as an upper bound, and the column below.
- A piece with one photograph: the photograph and "View larger" open the lightbox, through `components/piece/photo-alone.tsx`, an island of its own with no dots, thumbnails or status. Its lightbox has no place, no dots and no arrows: Close is its one button. All 74 pieces of the learner's store open the lightbox, 14 of them with one photograph.
- `components/piece/use-lightbox.tsx` holds what opens the lightbox, for both islands: the props of a button that opens it on a photograph, those of a photograph that is such a button, and the lightbox once its module has come.
- A piece with no photograph shows an empty square well.
- The cap uses `svh`, where modern-web-guidance's `responsive-design` guide asks for the dynamic `dvh`. A well sized by `dvh` would resize as a phone's address bar comes and goes, and move the page under the shopper. `svh` holds still at the smallest screen.

## The old tests

- `product.spec.ts`'s case "at 639 px the gallery keeps the phone's dots under a 4:5 photograph" pins the old store's well. It now expects a square well, by this ADR, and still waits for slice 27.
- The old `gallery-viewer.test.tsx` comes with slice 28 (ADR 0069), its case "gives a piece with one photograph no dots" with it. `gallery-viewer.test.tsx`'s own case stands in: one photograph has no place, no dots and no arrows.

## Considered options

- A: the 4:5 well, capped to the screen's height (598 px at 900). The landscape photographs keep their khadi bands.
- B: the square well at 6 columns, each photograph shown whole. A landscape photograph still sits between bands, 70 px each at 558 px.
- D: the well in each photograph's own shape. Medusa stores no photograph's width and height, so the page can't know the shape before the photograph loads, and the well would jump.
- A crop made on the server. Next.js's image optimiser resizes by width alone, so the browser crops.

## Consequences

- A crop hides a photograph's edges. The stall's photographs set the piece in the middle of a plain ground, so the crop takes ground: the bullock cart and the Krishna wall art keep the whole piece. A piece set off the middle would need a focal point for each photograph, which Medusa doesn't store: an Issue.
- With no script, the photograph opens nothing, so its edges stay hidden (Issue 162, item 3).
- A landscape photograph cropped to the square is drawn a third wider than its box, while `sizes` names the box, so the browser may scale it up to 1.33 times. Next.js's widths (640, 750, 828, 1,080) leave some room. Measure on a phone before a fix: an Issue.
- From 1,440 px the buy column is 6 columns wide, held to the measure (40rem), so Add to bag is 637 px wide, where it was 529.
- Every piece's page loads 0.2 KB more script on its first load: the page's chunk holds both islands now, 2.8 KB where it held 2.6.
- Zoom moves to lesson 67.
