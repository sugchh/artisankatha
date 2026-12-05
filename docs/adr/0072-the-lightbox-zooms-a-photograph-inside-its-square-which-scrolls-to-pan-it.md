---
status: accepted
---

# The lightbox zooms a photograph inside its square, which scrolls to pan it

The old lightbox zooms: Zoom out and Zoom in from 768 px, a pinch and a double tap, from whole size to four times, about the point under the fingers or the pointer. Its photograph sat whole in a khadi square, drawn at the zoom times the square's size, so panning was the square's own scrolling. Since ADR 0071 the lightbox draws each photograph in its own shape, with no square drawn round it.

From lesson 67:

- The levels are the old store's, in `lib/zoom.ts`, brought whole with its test: a pinch is held between 1 and 4 times, Zoom in and Zoom out step to the next whole level, a double tap zooms whole size to twice and anything closer back to whole, and `anchoredScroll` keeps the point under the fingers, the pointer or the middle where it was.
- Zoomed, the photograph is drawn that many times as wide as it fits, or as tall for one taller than wide (`Photograph`'s `zoom`). Its slide, the square of up to 620 px, becomes its scroller: a finger, a wheel, a trackpad or the arrow keys pan it, and no pan needs a drag. The square is the frame while zoomed, as in the old store, so a landscape photograph zoomed twice fills it.
- The slide centres the photograph with `safe` alignment: centred while it is smaller than the square, and from the square's edge once it overflows, so no side is out of reach.
- `anchoredScroll` takes a scroll, which is where the photograph's edge lies only while it fills its scroller. Ours is centred while it is smaller, so the lightbox passes how far the photograph's edge lies before the square's edge, which is less than nothing while it is centred.
- While zoomed, the row holds still (`overflow-x: hidden`), so a swipe pans; the arrow keys pan the photograph, where at whole size they step; and the photograph's region is named "Photo 1 of 3, zoomed". Previous, Next or a dot shows the next photograph whole.
- `sizes` grows with the zoom, by whole levels, so the browser picks a wider file from the same `srcset` once a shopper zooms, and shows the file it has until the wider one arrives. The old store asked for a 1,600 px file for every photograph the lightbox opened.
- The pinch reads touch events, with a move listener that isn't passive, so it can stop the browser zooming the page; each slide sets `touch-action: pan-x pan-y`, so the browser pans but never zooms there. Pointer events would give one model for touch and mouse, but once the browser takes a gesture as its own pan it sends `pointercancel` and no more events for it.
- No words under the photograph: "Pinch to look closer." stays out, by the learner's choice in ADR 0069.

## Considered options

- The photograph's own box as the frame while zoomed. Its shape would never change, but a landscape photograph would pan inside 465 px of the square's 620.
- `transform: scale()`. The photograph grows without moving anything around it, but a scroller never scrolls to a transformed box's top or left side, so half the photograph would be out of reach.
- CSS `zoom` on the img. It multiplies lengths, but a percentage width resolves against the slide, which isn't zoomed.
- A pinch-zoom library. A dependency for about 40 lines.
- modern-web-guidance's `2d-panning` guide is held back as volatile (`scroll-axis-lock`, in one engine), so the pan is plain scrolling in both directions.

## Consequences

- A trackpad's pinch on a laptop zooms the whole page, since the lightbox reads no wheel with `ctrl` held. The old store did the same. The lesson's Issue holds it.
- A mouse pans by its wheel, the scrollbar or the keys, not by dragging the photograph, as in the old store.
- Each photograph's first zoom fetches one wider file, and the browser draws the file it had, larger, until it arrives. On a 1x screen the wider file is sharper. On a 2x screen the file it had is often the whole source already, since the optimiser never enlarges a file past its source, so the zoom fetches the same pixels again under a new address: 62 KB for the diary's first photograph. Medusa stores no photograph's width, so the lightbox can't tell the two apart. The lesson's Issue holds it.
