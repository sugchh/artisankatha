---
status: accepted
---

# A piece's page lays its photographs in one scrolling row, beside a buy column that stays in view

Until lesson 63 a piece's page shows its first photograph, its name, its price, Add to bag and its description, in two halves from 1,024 px. The old store's page has the trail, every photograph, a buy column that stays in view, "About this piece", the piece's facts and much more (Issue 31). Slice 38 brings it in four lessons: 63 the page's layout and every photograph with no script, 64 the gallery's thumbnails, dots and caption, 65 the lightbox, 66 "Similar pieces" and the not-found page's ways on (Issue 32).

From lesson 63:

- The page is a grid of 12 columns from 1,024 px, as DESIGN.md's Layout says. The gallery, with the trail at its head, takes 6 columns (7 from 1,440 px). The buy column takes the rest, its first line level with the photograph's top. "About this piece" sits under the gallery. Below 1,024 px the page is one column in that order.
- On a screen at least 55.5rem tall the buy column stays in view while the gallery and the record scroll, 24 px under the top of the screen. The old store stops it 24 px under the header's pinned row, which slice 23 brings in round 3. A shorter screen scrolls the column with the page, so nothing in it is ever out of reach.
- The trail ends at the piece's kind, since the h1 names the piece. The kind is the piece's first category that Medusa's category list shows (`readFirstCategory`): Medusa's answer for a product lists the categories the operator keeps internal too. The category page and the piece page build that step with one function, `categoryCrumb`.
- The gallery holds every photograph, in the order the operator gave them in Admin. More than one sit in one row that scrolls sideways and snaps to each photograph, as the `carousel` guide of modern-web-guidance builds it: native scrolling and scroll snap, a region a keyboard can reach, each slide a group named "2 of 3", and `overscroll-behavior-x: contain`. A swipe, the scrollbar and the arrow keys move it, with no script. One photograph stands alone, with no row to reach.
- Each photograph is shown whole in its khadi well, where a card crops it. The first is the page's largest paint, fetched at high priority. The others are lazy at low priority, which the `optimize-image-priority` guide asks of a carousel's hidden slides.
- "About this piece" is a section with an h2 at the H3 size: the description's paragraphs, then the old store's colour note.

## What waits

- A photograph's written alt. The old store writes one for each photograph from its catalogue module (slice 27, round 3), and the seed's `catalogue.json` holds them. Medusa's image has no alt, so each photograph's alt is the piece's name, and the slide's name gives its place. ADR 0052 turned down keeping a piece's facts in Medusa's metadata until slice 27, and an alt is one of them.
- The row's own controls and caption: thumbnails from 640 px, dots below it, and "Photo 2 of 3" said as it changes (lesson 64). Until then the row shows no mark of its place, and a Mac with a trackpad hides its scrollbar until it scrolls. A slide's name tells a screen reader.
- The facts, the care, what's included, the provenance line, the chalk aside, "incl. GST", the stock line, the delivery check, a sold piece's page and the structured data: slices 27, 35, 40 and 44.

## The old tests

- `tests/e2e/browse/product.spec.ts` comes whole (ADR 0011). Its case for a handle the backend doesn't serve runs, and `pages.spec.ts`'s own case for it goes. Fourteen cases wait: three for lessons 64 and 65 of slice 38, one for slice 23, one for slice 40, three for slice 48 and six for slice 27. `CONSTRAINTS.md`'s cases that wait go from 111 to 124.
- Two things change so the old file passes this repo's stricter TypeScript, and this ADR is their reason. `tests/e2e/tsconfig.json` takes ES2023's library, since the old file sorts with `toSorted`, as the storefront already does. The lightbox case's two pairs of button names are written `as const`, since `noUncheckedIndexedAccess` reads an item of a plain array as possibly missing.
- `client-islands.test.ts`'s case "slice 38: app/products/[handle]/page.tsx holds each of them itself" runs: the trail's links are the page's own.
- The old `product-page.test.tsx` (1,091 lines) and `gallery-viewer.test.tsx` come with slice 28, as ADR 0052 says of the listing's unit tests. They import the old catalogue answer and its fixtures.
- The store's own: three browser cases (the trail and "About this piece"; the row the keyboard moves; the buy column beside the gallery and in view), the gallery's markup in `piece-gallery.test.tsx`, Photograph's alt and whole fit, `toPieceDetail`'s photographs and categories, and `readFirstCategory`.

## Considered options

- Bring the gallery's island in this lesson, with its thumbnails and dots. With the page's grid, the trail and the record, that is about 200 lines: more than a lesson's 45 minutes.
- Thumbnails as links to each slide's `#photo-2`, which work with no script. A link to a fragment also scrolls the page itself down to the slide and adds a step to the Back button for each photograph.
- A row where the next photograph peeks in at the edge, as a mark that more follow. DESIGN.md has each photograph fill the column, and the old store removed a 4 px sliver of the next slide as a fault.
- Put each photograph's written alt in Medusa's image metadata now. Admin's metadata fields check nothing, and slice 27 would replace them.

## Consequences

- The page sends one photograph at high priority, as before. The row's other photographs load as the browser sees fit for a lazy image near the screen.
- The piece's page reads one more cached entry, the category list, after the piece: a page the cache has seen asks Medusa nothing new.
