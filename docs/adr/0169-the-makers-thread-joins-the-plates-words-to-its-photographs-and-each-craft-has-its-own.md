---
status: accepted
---

# The maker's thread joins the plate's words to its photographs, and each craft has its own

The plate drew its lead at about 3:4 beside two photographs at 4:3 (the old store's ADR-261). A 4:3 frame shows half of a 2:3 photograph's height, so on the live home two dupattas were cut at the neck and the hem. On 23 December 2026 the owner asked for the section at 4:5, the shape of a piece's card, and for one that dokra or any other craft can use. They saw nine layouts on a canvas with the store's own photographs, tried a tall lead on the development store and found it "very funny" round a square photograph, and then asked for something unique. They chose H, the maker's thread: "build h its perfect". They also asked that it hold at every width.

## What a shopper sees

- Four photographs of the newest batch, each 4:5, at four sizes and heights beside the words, or under them below 1,024 px. A phone shows three.
- One neem line from under the words, behind the photographs, to the craft's own tool. Kantha's is a running stitch from a knot to a needle. Dokra's is the wax wire that is wound round a model before it is cast, from its loops to a coil.
- Sabai, pattachitra and Chhau masks have the stitch of the store's mark from a knot to a knot, and so has a batch of several crafts. A needle would say something of them that nobody has checked. A line of their own is a drawing each, in one file.
- The words come first at every width. From 768 to 1,023 px they followed the photographs before.
- About keeps its three photographs as they were.

## How it is built

- `Showcase` in `components/editorial/showcase.tsx` is the section: a heading, a line, one way to the pieces, a second link if there is one, up to four photographs and a craft. As the head of a page it holds the h1, the page's one haldi button and the first photograph fetched. Anywhere else its heading is an h2, its button is an outline pill and its photographs wait. `Plate` hands it the newest batch, so a dokra batch takes the plate, wire and all, on the day it is the newest.
- `MakersThread` in `components/editorial/makers-thread.tsx` draws the line as an inline SVG, once for each of the three ways the photographs stand, and CSS shows one. No script reaches the browser.
- The photographs stand by percentages in a box of a fixed shape, and the line is drawn in that box's px, so the two grow together. The line's own width and its stitches don't grow (`vector-effect`).
- From 1,024 px the words and the box share one grid cell. The box sits at its foot and the words keep 6 percent of its width clear under them, so enlarged text or a long headline makes the section taller and never reaches the line.
- The batch's photographs are chosen as before: the newest piece of each item type, then the newest pieces. The owner will retake the photographs at 4:5, so nothing weighs a photograph's shape.
- With four on the plate and six in "Just in", ten photographs of one craft can be on the page before its tile, and ten is all a craft's value carries. The tile now looks on through the stall's first page. Raising the ten instead would have had a new backend answer eleven to an old storefront, which refuses more than ten, for the seconds between the two in a release.

## Measured

- On the development store on 23 December 2026, for kantha, dokra and sabai: every width from 280 to 1,500 px, then every 80 px to 2,560 px, 1,235 in all. Each photograph is 4:5, none meets another or the words, the page never scrolls sideways, and the line is on the screen and at least 8 px from the words. With the text at 200 percent the same holds at 324 widths. The first run found two faults, both fixed: the line left the screen from 616 to 639 px, and at 200 percent the button met a photograph from 1,024 to 1,044 px.
- Below 640 px `sizes` says 48vw where the first photograph is drawn at 53. A phone 430 px wide at 3x then takes the 640 px file, 48 KB for the live home's saree, and not the 960 px one, 95 KB.

## Considered options

- One large and two small, all at 4:5; three equal; five across; one large and four small; six small; one row of four; and a triangle of three or six. Each is a grid that any shop could have.
- A lead at 2:3, built first and taken out. It fits a 2:3 photograph exactly and shows two thirds of a square one, with the piece lost in its ground.

## Consequences

- A photograph that isn't 4:5 is cropped round its middle until it is retaken: 114 of the live store's 125 are another shape today.
- The three drawings of a line and the photographs' places are one design in two files. A change to one is a change to the other, and the browser cases at 320, 639, 640, 1,023, 1,024 and 1,440 px hold them together.
- The browser cases for the plate's old shape go with it: its words beside its photographs at 640 and 767 px, and its three photographs whole in one row at 768 and 1,023 px. The home's two journeys count four photographs, and three on a phone. The unit cases of the plate's photographs and of "each photograph once" count four too, and the case that held a value's photographs to the plate's three, Just in's six and one more now holds the tile's look through the first page.
