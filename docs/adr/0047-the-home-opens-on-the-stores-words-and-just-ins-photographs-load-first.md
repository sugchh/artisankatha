---
status: accepted
---

# The home opens on the store's words, and Just in's photographs load first

The old home opens on the plate: the newest arrival batch in its own photographs and words, whose lead photograph is the home's LCP image (`DESIGN.md`, The home's sections). The old page streams its sections behind one Suspense boundary, and "Just in at the stall" lets every photograph wait until its card nears the screen. This store has no arrival batch until slice 28. Lesson 45 builds the home from what the store has now. The owner chose the page without a boundary on 30 November 2026.

- The plate shows what the old plate shows with no batch: a headline, the line from the old `content/home.md`, and "Shop all pieces". It reads nothing from Medusa. The headline is the owner's, chosen on 30 November 2026 in place of the old "Every piece has a maker and a place": "Stitched, cast, woven and painted", how kantha, dokra, sabai and pattachitra are made, in the order the line names them.
- "Just in at the stall" reads the six newest pieces before the page is sent, with no Suspense boundary round it.
- With no photograph on the plate, Just in's first row sits in a phone's first screen, and its first card's photograph is the home's largest paint. So its first two photographs are fetched at high priority and the next two at once, as the shop's are. The fifth and sixth wait: they are hidden below 640 px and from 1,024 px, and a hidden photograph that waits is never fetched.
- The home's row in `tests/lhci/budgets.cjs` takes `photo: true`, so its LCP line reads the load with Chrome slowed (ADR 0044).

## Why no boundary

React puts a preload for each photograph that doesn't wait into the page's `<head>`, ahead of the scripts, when the photograph is in the page's first chunk. Behind a Suspense boundary, Just in comes in a later chunk, after the scripts' tags, and its first photograph shares the slow line with them.

Measured on the owner's Mac on 30 November 2026, Lighthouse with Chrome slowed (the mobile preset, CPU 4x), the two builds in turns, five runs each, on the browser tests' six pieces:

| The home                   | First photograph finished | LCP in the speed gate   |
| -------------------------- | ------------------------- | ----------------------- |
| Just in behind a boundary  | 1.26 to 1.91 s            | 1.88 to 1.96 s (3 runs) |
| Just in in the first chunk | 1.31 to 1.36 s            | 1.50 to 1.61 s (3 runs) |

Without the boundary the page's first byte waits for Medusa's two reads: 45 ms against 7 ms on the Mac.

## Considered options

- Just in in the first chunk, its first row fetched first, chosen.
- Just in behind a Suspense boundary, as the old home streams its sections. The plate paints before Medusa answers, and the photographs arrive about 0.5 s later. The home's slowed LCP sat 0.04 to 0.12 s under its 2.0 s warning line.
- Every photograph of Just in waits, as the old store's do. A photograph that waits starts its fetch only after the layout, and web.dev's guide to LCP says never to lazy-load the LCP image.

## Consequences

- A slow Medusa holds the whole home, as it holds the shop: each of the two reads has a 10 s deadline (ADR 0032). Lesson 46 keeps the catalogue's read in Next.js's cache, so most visits skip it.
- When slice 28 puts the batch's photographs on the plate, the plate's lead photograph is fetched first, Just in's photographs wait again, and the question of a boundary comes back with the old sections.
- The speed budget loads the home three more times: about a minute more on GitHub.
