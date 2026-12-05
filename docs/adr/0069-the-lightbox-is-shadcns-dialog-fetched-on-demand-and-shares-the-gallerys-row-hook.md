---
status: accepted
---

# The lightbox is shadcn's Dialog, fetched on demand, and shares the gallery's row hook

A piece's gallery shows one photograph at a time in a row as wide as the page's column (ADR 0067, ADR 0068). The old store opens the photographs larger in a lightbox: "View larger" under the gallery, and each photograph itself, open them over kajal at 92 percent, one at a time in a square of up to 620 px, with the piece's name, the photograph's place and Close above it. Below 768 px its dots sit under the square, and from 768 px Previous and Next stand beside it (the old `gallery-viewer.tsx`, its ADR-150 and ADR-270; DESIGN.md's Dot pager, Colors and Depth). The learner chose shadcn's Dialog for it on 5 December 2026.

The old lightbox also zooms: Zoom in and out from 768 px, a pinch and a double tap, the zoomed photograph panned by scrolling. That is lesson 66, so this lesson stays within its 45 minutes.

From lesson 65:

- `components/ui/dialog.tsx` is shadcn's Dialog as `npx shadcn@4.23.0 add dialog` writes it, rewired by DESIGN.md's Dialog: a cotton panel at the 24 px corner over the kajal scrim at 42 percent, fading over 200 ms. The lightbox passes its own classes for a full screen with no panel, and its backdrop's, kajal at 92 percent over 280 ms. The kit's trigger, header, footer, description and floating Close are left out, as in the Sheet (ADR 0040), and the CLI's `button.tsx` is deleted again.
- `components/piece/gallery-viewer.tsx` is the lightbox. The gallery's island fetches it, and Base UI with it, when a shopper first reaches for "View larger" or a photograph, by pointer or by focus (`lib/on-demand.ts`). `dialog.tsx` joins `ON_DEMAND` in `client-islands.test.ts`.
- The lightbox opens on the photograph the gallery shows, and starts again there at each opening. Close takes the focus when it opens. Escape and Close close it, and the focus goes back to the control that opened it. The lightbox covers the whole screen, so no press lands on the backdrop.
- A swipe, the arrow keys, a dot below 768 px, or Previous and Next from 768 px move it on. The photograph shown is a region named by its place, "Photo 2 of 3", and the only photograph a screen reader meets; the arrow keys keep the focus on it as it changes. A status above says the place, its word "Photo" read but not shown.
- `lib/use-slide-track.ts` holds what the gallery's island did with its row: the record of `lib/slide-track.ts`, one look at the row a frame while the shopper scrolls, `scrollend` or a 100 ms pause for a rest, and a press that scrolls to a photograph. The gallery's island and the lightbox each call it for their own row. The lightbox's row starts on its photograph before the first paint, so the hook reads the row's place in a layout effect for both.
- `components/piece/dot-pager.tsx` draws the dots for both, on cotton under the gallery and on kajal in the lightbox, where the pill is cotton and the focus line is cotton.
- The lightbox's Close and its arrows are two more entries in `button-variants.ts`, the one table of button classes: `lightboxClose`, the one jute edge on a control, and `lightboxStep`, 56 px cotton circles that turn into an empty sutli ring at either end. `control-edges.test.tsx` holds both. Turbopack keeps the table whole in each chunk that imports it, so about 0.1 KB of their classes rides in six chunks that never draw them.
- The lightbox draws each photograph with `Photograph`, in a new `lightbox` look, at up to 620 px. The photograph shown and its two neighbours load at once, the rest as the shopper nears them.
- No hint in words under the photograph. On a phone the old lightbox says "Swipe for the next photo. Pinch to look closer." The learner chose on 5 December 2026 to show no such text: the dots, and the swipe itself, are the way through. A phone keeps 24 px clear under the dots instead.
- A slide of the gallery is a button now, out of the tab order, named "View larger: " and the piece's name, with the zoom-in cursor. "View larger" is the keyboard's way in. With the script off, "View larger" hides.

## What waits

- Zoom, and "View larger" for a piece with one photograph, whose lightbox has no dots and no arrows: lesson 66.
- The caption under the lightbox's photograph, and a written alt for each photograph: slice 27's catalogue module.

## The old tests

- `product.spec.ts`'s lightbox case reads a small batch's caption, names a thumbnail by its shot and zooms. It now waits for slice 27, the last of those to come, in place of slice 38. One line changes, by the learner's choice above: it expects no hint where it expected "Swipe for the next photo. Pinch to look closer."
- A case of the store's own stands in: "View larger" and each photograph open the lightbox on the photograph shown, a dot, a swipe, an arrow and an arrow key move it on, a second press before the first one's scroll has started wins, axe passes with it open, and Escape gives the focus back. The laptop's square takes the room under the top row up to 620 px, where the old case expects it bound by the height: the old case's caption row takes that height away.
- The old `gallery-viewer.test.tsx` comes with slice 28, since it takes slice 27's photographs. `gallery-viewer.test.tsx` here is the store's own.

## Considered options

- The native `<dialog>`, which modern-web-guidance's `dialog` guide asks for. The browser gives it the focus trap, the inert page, Escape and, where `closedby` is supported, Android's back gesture. The store's menu and Sort's sheet are already Base UI's Dialog, which animates the backdrop's fade, names the opener with `finalFocus` and locks the page's scroll, and the learner chose shadcn's Dialog. Android's back gesture leaves the page with the lightbox open, as with the menu: an Issue.
- The server drawing the lightbox's photographs and handing them to the island, as it does the slides. Every first load would then carry each photograph's addresses again for a lightbox most shoppers never open. The lightbox draws them on demand instead, with `getImageProps` in its own chunk.
- The lightbox's Close and arrows in `gallery-viewer.tsx`, as the old store has them. They would not reach the other chunks, but a second place for button classes is what the learner asked to avoid on 29 November 2026.
- A second copy of the row's scroll handling in the lightbox, instead of the hook.

## Consequences

- The piece's page loads 1.4 KB more script on its first load: the triggers, `useOnDemand` and the hook's share. The lightbox's own chunk is 8.5 KB, fetched at the first reach. Base UI's core, 31 KB, is the chunk the menu already fetches on demand.
- Lesson 66 adds the zoom to `gallery-viewer.tsx`, and each photograph becomes its own scroller when zoomed.
