---
status: accepted
---

# The lightbox shows each photograph in its own shape, at the screen's middle

The lightbox drew each photograph whole in a khadi square of up to 620 px (ADR 0069). From 768 px the square took all the room under the 88 px top row, so on a screen less than 708 px tall it ran to the screen's bottom edge. The old store kept a caption row under it, which slice 27 brings. On 5 December 2026 the learner saw it on a 1294 by 686 screen: a 598 px square with nothing under it, its middle 44 px below the screen's, and a landscape photograph between two khadi bands of 75 px. They said it felt "very odd and not centered", and from a canvas of two fixes chose the second.

From lesson 66, step 8:

- From 768 px the top row's 88 px is kept clear under the square too, so the square sits at the screen's middle: `md:pb-22` on the area that holds it. At 1294 by 686 the square is 510 px; from a screen 796 px tall it is 620 px again. Below 768 px nothing changes: the dots sit under the square, 24 px from the screen's edge.
- The photograph keeps its own shape inside the square, as large as the square lets it, at the 20 px corner, on the lightbox's near-black ground. The square is no longer drawn: no khadi round the photograph. The arrows still stand 32 px from the square, and the photograph shown is still the region the focus reaches.
- Medusa stores no photograph's width and height, so the lightbox reads each file's shape once it loads. A photograph is drawn as wide as the square (`Photograph`'s `lightbox` look, `w-full h-auto`), and one taller than wide as tall as the square (`lightboxTall`, `h-full w-auto`). The img's own size can't do it: with `srcset`, the browser divides the file's pixels by the width it picked, and the optimiser never enlarges a file past its source, so on a 2x screen a 1,447 px photograph would come out 467 px wide.

This replaces DESIGN.md's khadi well for the lightbox alone. Every other photograph still sits in one.

## Considered options

- Fix 1 of the canvas: the room below, with the khadi square kept. The square is centred, but a landscape photograph keeps its bands.
- A box in each photograph's own shape drawn on the server. Medusa stores no width and height.
- `object-fit: contain` on a transparent square. The photograph keeps its shape, but its corners stay square, since a radius rounds the img's box and not what it draws.

## Consequences

- Before a photograph loads, its img takes the 4:5 shape its attributes give it, and nothing shows. A photograph that isn't cached yet appears in its own shape once it arrives. On a phone the lightbox asks for the same files as the gallery, which are cached. A tall photograph is drawn by its width for the moment between its load and the next draw, inside a square that hides what overflows.
- The lightbox's square on a short laptop is smaller than before: 510 px against 598 at 686 px tall.
- On a phone the dots stay 12 px under the square, so under a landscape photograph they sit 56 px below it: the photograph keeps the screen's middle.
- Lesson 67's zoom works on the photograph's own box, not on a khadi square.
