---
status: accepted
---

# The gallery's dots and thumbnails are a small island over the native row, with no carousel library

Lesson 63 put a piece's photographs in one row that scrolls and snaps with no script (ADR 0067). Nothing on screen marked the row's place, and a Mac with a trackpad hides the scrollbar until the row moves. The old store's gallery adds dots on a phone, thumbnails from 640 px and the place said as it changes, in one client island over a native scroll-snap row (its `gallery.tsx`, `dot-pager.tsx` and `lib/slide-track.ts`). DESIGN.md's Dot pager and Layout sections say the same.

From lesson 64:

- `components/piece/gallery-track.tsx` is the gallery's island. Below 640 px it draws a dot for each photograph under the row, a 24 px button named "Photo 2 of 3" whose drawn mark is a kajal pill for the photograph shown and a sutli dot for the others. From 640 to 1,023 px a row of thumbnails takes the dots' place, and from 1,024 px a column of them stands at the row's left. A thumbnail is a 64 by 80 px photograph in a button with the same name, the one shown inside a 2 px kajal ring. The current dot and thumbnail carry `aria-current="true"`.
- The column and the row of thumbnails are two copies of the same buttons, each placed where it is read, so the tab order meets the column before the photograph, as the eye does. A copy hidden by CSS is out of the tab order, and its photographs are lazy, so the browser fetches each thumbnail once.
- The server draws every photograph and hands the island the slides and thumbnails as finished elements. The island holds no image code and no class-merging engine, and `client-islands.test.ts` lists it with the other islands.
- `lib/slide-track.ts` keeps the row's record with no DOM: the photograph shown, the photograph a press is scrolling to, and the photograph the row last came to rest on. A press marks its photograph at once, and the frames of its own smooth scroll mark none of the photographs it passes. A rest short of the pressed photograph belongs to a scroll that a later press replaced, and is passed over. A touch, a wheel or a key on the row hands it back to the shopper.
- The island looks at the row's place once a frame while the shopper scrolls, and not at all while a press scrolls it. It says the place in a polite status, "Photo 2 of 3", once the row comes to rest on another photograph, and says nothing as the page opens. A rest comes from `scrollend`. Safari before 26.2 has no `scrollend`, so there a pause of 100 ms in the scroll events stands in.
- The island reads the row's place once it starts, since a shopper on a slow phone may swipe before the script runs.
- A press scrolls smoothly through CSS, `scroll-behavior: smooth` inside `prefers-reduced-motion: no-preference`, and at once under reduced motion. A press on the photograph already shown scrolls nothing, so it comes to rest at once.
- The dots and thumbnails mark the place, so the row's scrollbar hides (`scrollbar-width: none`). With the script off (`@media (scripting: none)`) the scrollbar stays, and the dots and thumbnails, which would do nothing, hide.
- `Photograph` takes a `look`, `card`, `slide` or `thumbnail`, in place of lesson 63's `whole`. A thumbnail is cropped at the 12 px corner, and has no `sizes`, so Next.js gives it a 1x and a 2x address.
- The slides' `sizes` take the thumbnails' column of 86 px off the gallery's width from 1,024 px. A photograph alone keeps the whole width.

## What waits

- A caption under the photograph, by its shot ("The whole piece", "Up close") or a small batch's line, and a thumbnail named by its shot: slice 27's catalogue module. Until then the place is said in the status alone.
- "View larger", a photograph as the lightbox's trigger, and the lightbox: lesson 65.

## The old tests

- `product.spec.ts`'s two band cases, "from 640 to 767 px …" and "at 639 px …", name a thumbnail by its shot ("Up close. Photo 2 of 2"), read the batch caption and press each photograph as a button. They now wait for slice 27, not slice 38, since the catalogue module is the last of the three to come. Their tests do not change.
- The store's own cases stand in until then: the dots on a phone and the thumbnails' column from 1,024 px move the row, mark the photograph shown and say its place; from 640 to 1,023 px the thumbnails run in a row under a photograph no taller than 60 percent of the screen, and at 639 px the dots sit under a 4:5 photograph.
- Lesson 63's case for the row reaches it by Tab from the trail. From 1,024 px the thumbnails' column comes first, so on the laptop the case presses Tab four times.

## Considered options

- shadcn's Carousel, on Embla. It hides every photograph but the first until its script runs, since its viewport is `overflow: hidden` and Embla moves the row with transforms. It costs about 9 KB of script on the first load against about 2.5 KB, imports `cn` and shadcn's Button, which `client-islands.test.ts` refuses, and would change four tests. The research is in the course's `research/shadcn-gallery.md`. The learner chose this plan on 5 December 2026.
- Previous and Next buttons, which the `carousel` guide of modern-web-guidance builds. The old store's gallery has none (its ADR-150), DESIGN.md gives the lightbox alone Previous and Next, and its old case expects none in the gallery. The dots, the thumbnails and the row's arrow keys reach every photograph.
- One copy of the thumbnails, moved to the row's left by the grid from 1,024 px. The tab order would then meet the photograph before the column that stands at its left.
- The thumbnails as links to `#photo-2`. A link to a fragment scrolls the page as well, and adds a step to Back for each photograph (ADR 0067).
- `scrollsnapchange` for the rest. Only Chrome and Edge have it today.

## Consequences

- The piece's page loads one more small chunk of script, the island's. Its 160 KB speed row has room for it.
- Lesson 65's lightbox can reuse `lib/slide-track.ts` for its own row.
