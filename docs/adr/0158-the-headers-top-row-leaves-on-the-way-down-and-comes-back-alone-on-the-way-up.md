---
status: accepted
---

# The header's top row leaves on the way down and comes back alone on the way up

Until now the whole header scrolled away with the page, so a shopper far down the shop went back to the top for the search or the bag. `DESIGN.md` pinned the top row at every scroll, as the old store did (its ADR-253), and that waited for slice 23 (ADR 0056). On 22 December 2026 the owner looked at prototypes in Claude Design and chose the one that hides and returns, with the top row alone: with the navigation the returning header was too big. The old store had turned this way down, for its script and for a header that moves while a shopper reads. The owner has seen it move, and most browsers now need no script for it.

## What a shopper sees

- The page's top is as it was: the announcement bar, the row, and from 768 px the navigation.
- The row holds the top of the screen until the header's end has scrolled by. From there a page scrolled down slides the row out of view, and a page scrolled up, anywhere, brings the row back without the navigation.
- It slides over 200 ms, and under reduced motion it fades where it stands.
- While a control in the row has the keyboard's focus, the row stays. A press of the mouse doesn't hold it.
- The checkout's row always stays, under the hold bar while a hold runs. It is the way to Help and back to the bag.
- The row is pinned only while it keeps the lines it is drawn with, on a screen at least 30em tall. Otherwise the header scrolls away with the page, as before. The widths it needs are the old store's, measured there, but for the checkout's row from 768 px: 39em, where the old store had 37.5em. On Linux each letter takes whole pixels, and there its words need 37.6em, so with the text at 128 % in a 768 px window the row broke onto two lines.
- What stays in view beside a scrolling page (a piece's buy column, the bag's summary, a craft's words) stops 24 px under the row's place, and keeps that place while the row is out of view.

## How it is built

- **Chrome and Edge, from 144, do it in CSS.** The root is a scroll-state container, and `@container page scroll-state(scrolled: bottom)` answers which way the page last scrolled. This is the `content-first-noise-reduction` guide of modern-web-guidance. It works before the page's scripts run, and without them.
- The guide also asks `scrollable: top`, whether anything is left to scroll up to. This store leaves it out: a sheet locks the page with `overflow: hidden`, and Chrome from 160 then answers that the page scrolls no way, so opening the filters or the bag brought the row back. The pin's query below already shows the row at the page's top.
- **Safari and Firefox can't answer that yet**, so there a small island (`pinned-row.tsx`) follows the scroll and marks the row. It listens only where `CSS.supports("container-type", "scroll-state")` says no. A position past the page's ends, which Safari reports while the page bounces, counts as the end (`lib/scroll-way.ts`).
- Chrome and Edge from 133 to 143 know scroll-state queries but not `scrolled`. They keep the row pinned, and so does a browser without the page's scripts.
- **When the header's end has left the screen** is a second query. The row sticks inside a taller box, the pin, whose foot lies over the page, draws nothing and lets every press through. The pin sticks once the header's length has scrolled by, and `scroll-state(stuck: top)` says so. The guide hides its bar at once, which here would leave an empty band between the announcement bar and the navigation.
- `header-away`, a variant in `theme.css`, joins the two ways, so the row's classes say each thing once.
- `--header-row-height` on the root is the row's height while it is pinned, and 0 otherwise. The root's scroll padding counts it, so a focused control never stops behind the row, and the columns beside a scrolling page read it.

## The old tests

`CONSTRAINTS.md`'s cases that wait go from 114 to 106. Eight cases of slice 23 run: the theme's in `theme.test.ts`, five in `shell.spec.ts`, one in `product.spec.ts` and one in `bag.spec.ts`. They read the row while it is shown, which it still is after a script moves the page to a place. What changes in them, and in the store's own:

- `checks.ts` finds the row one box further in, inside the pin, and `openOverPinnedRow` moves the page to a place and not by a distance, which would hide the row.
- `shell.spec.ts`'s case of the row's lines puts a piece in the bag first. The old checkout opened with an empty bag, and this store's sends that shopper to the bag, so the case never met the checkout's row.
- `bag.spec.ts`'s first add reads an empty alt on the drawer's photograph, since the name beside it says what it shows (ADR 0083).
- `product.spec.ts`'s own case of the buy column expects it 24 px under the row's place, with the row out of view, and `craft.spec.ts`'s own case of a craft's words expects the same 24 px.
- `theme.test.ts`'s case of the hold bar and `hold.spec.ts`'s two countdown cases count the row's height in the root's scroll padding, and find the row under the bar. Their walk back up the page with the keyboard finds no control behind the row either.
- `bag/page.test.tsx`'s case of the summary reads its place 24 px under the row.
- `error-state.test.tsx`'s case of slice 23 still waits: it reads the root error page, which this store doesn't have.

The store's own cases are in `header-scroll.spec.ts`, at a phone's and a laptop's width, and each failed on the build before this one. Chromium runs both ways: for the script, the case takes the CSS answer away before the page loads.

## Considered options

- Pinned at every scroll, as `DESIGN.md` had it. Rejected by the owner: it takes 57 to 69 px of every screen.
- The whole header returns, with the navigation. Rejected by the owner as too big.
- The script in every browser. One way to build it and not two, but Chrome and Edge would run it at each scroll for what their CSS answers, and the row would wait for the page's scripts.
- Hide as soon as the page scrolls down, as the guide does. Rejected for the empty band above.

## Measured

With `npm run test:lhci` on the owner's Mac on 22 December 2026, release 0.3.0 with this header and without it, built with the same settings. Pull requests 348 and 349 came in after. Lighthouse CI ran on Chromium 159, build 1255, since the Mac doesn't hold the build that Playwright pins.

- All 18 pages keep their budgets. The layout shift is 0 on every page.
- Each page carries 0.5 KB more script and 0.6 KB more CSS. A piece's page goes from 157.8 to 158.3 KB of its row's 160, which leaves 1.7 KB for what comes next.
- The largest paint of the five pages loaded with Chrome slowed comes 3 to 43 ms later (the home 1,662 to 1,699 ms, the shop 1,727 to 1,745, a piece 1,785 to 1,788, search 1,717 to 1,736, the bag 1,651 to 1,694). One page's own three loads differ by up to 127 ms, and the two builds didn't take turns, so this can't tell a small delay from none. The row is 2,000 ms.

## Consequences

- No test here runs in Safari or Firefox. The script was read in Chromium with the CSS answer taken away. Try the header in Safari on an iPhone after the release.
- When Safari and Firefox answer `scrolled`, the island and `lib/scroll-way.ts` can go, and the variant keeps its first half.
- A part added to the row raises its need in `theme.css`, or the case of the row's lines fails.
- On the bag, a screen 40rem tall holds an ordinary summary under the row (521 px of 547). One with the note on cash on delivery is 649 px, and its foot shows at the page's end, as it did before on such a screen.
