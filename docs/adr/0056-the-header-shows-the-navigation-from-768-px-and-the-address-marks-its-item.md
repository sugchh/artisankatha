---
status: accepted
---

# The header shows the navigation from 768 px, and the address marks its item

Until lesson 52 the navigation lived in the phone menu alone. The menu's button leaves at 1,024 px, so a laptop's header held the lockup, the account and the bag, and no way to a kind of piece. `DESIGN.md` puts the navigation under the header's row from 768 px: a strip until 1,024 px, then a centred row, with the item of the page shown at 700 over a 3 px kajal underline.

From lesson 52:

- `components/layout/navigation.ts` names the navigation once, as `PRIMARY_NAV`: New in, then the four kinds of piece. The menu's rows, `MENU_NAV`, are the same list today.
- `components/layout/nav-links.tsx` draws the links. It is a Client Component, because the mark needs the page's address, and the header is drawn once for every page. It reads the address with `usePathname` and `useSearchParams`, and asks `currentNavItem` which item the page is (ADR 0042). The menu's drawer calls the same hook, `useCurrentNavItem`.
- The part that reads the address sits behind a `Suspense` boundary of its own, and the same links, unmarked, are its fallback. A page drawn ahead of time has no address, so without the boundary `next build` stops. With it, the static shell keeps every link.
- Every page of this store reads the session's cookie in its header. Next.js then draws the boundary on the server at request time, with the real address. So the HTML a browser receives already marks the item: measured on `/shop/textiles` and on `/shop?sort=price_asc`.
- The mark hangs on `aria-current="page"` alone. Every link carries the same classes, and the ones for the mark begin `aria-[current=page]:`. An item can't look current without saying so to a screen reader.
- Each cell keeps the width of its words at both weights. An invisible copy of the words lies under them at the weight they aren't drawn in: 700 under an item at rest, and 600 under the current item. It is a pseudo-element with an empty alternative text, so Chrome names each link once. Marking an item moves no other item. The first version kept the copy at 700 always, as the old store does. Pull request 134's first check failed on it: Chrome on GitHub's Linux runner draws "NEW IN" 1 px wider at 600 than at 700, so the marked cell shrank and the row moved by half a pixel.
- `components/layout/site-header.tsx` puts the links in a `nav` named Primary, hidden below 768 px. Until 1,024 px the strip reaches to the screen's edges and scrolls sideways when enlarged text leaves it no room. From 1,024 px the row is centred and wraps.

## The old tests

- `lib/current-nav.test.ts` reads `PRIMARY_NAV`. ADR 0042 planned to put the old line, `primaryNav(true)`, back in this lesson. It stays out: `true` is the Blog's switch, and this store has no Blog. Here the navigation is a list, not a function of the Blog's state. The function and the old line come with the Blog's page (slice 70).
- The old `components/layout/navigation.test.ts` stays out until the footer's links come (slice 46). Its first line calls `footerGroups`, and each of its ten cases reads the footer's columns or the Blog.
- The two old navigation cases of `tests/e2e/browse/shell.spec.ts` still wait. One opens the Blog and the crafts (slice 70), and the other opens Help (slice 46). Six cases of the store's own stand beside them: the row's links, the mark after a load and after a press, the distances from each rule at four widths, and enlarged text.
- The store's own unit tests are `components/layout/nav-links.test.tsx` and a second header case in `shell.test.tsx`. The old store tests its row in the browser alone.

## Considered options

- A Client Component behind a boundary, with the links as its fallback, chosen. The old store does the same.
- The mark from the server alone. The header is in the root layout, which sees neither the path nor the query (ADR 0042).
- `useSelectedLayoutSegments`, Next.js's hook for a layout's active links. It reads the path and not the query, and Gifts under ₹1,000 will share `/shop` with New in.
- Two class strings, one for the item at rest and one for the current item, picked in script, as the old code does. The mark could then drift from the attribute.
- The row's links read from Medusa. The owner chose code on 2 December 2026 (ADR 0055).

## Consequences

- Every page now carries the row, though a phone hides it. Measured on a production build: 0.5 KB more script (147.3 KB of the store's own, where it was 146.8 KB), and 0.6 to 1.3 KB more HTML on the wire. The server writes the five links twice: once in the static shell as the fallback, and once marked.
- From 768 px a page's load starts the fetch of four more static shells, one for each kind of piece. A phone starts none of them: a link that isn't drawn never enters the viewport.
- The header is 138 px tall from 768 px and 130 px from 1,024 px, where it was 69 px. In a window of 1,280 by 700 px it takes 18.6 % of the first screen (Issue 23).
- From 768 px to 1,023 px a page with the menu open holds two navigation landmarks, Primary and Menu, with the same five links. The `modern-web-guidance` guide `navbar` builds both from one list. This store keeps the Sheet (ADR 0040).
- Crafts of India, the Blog and Gifts under ₹1,000 each join `PRIMARY_NAV` with their page (ADR 0041). The five items take 417 px today. By the widths of their words, eight will be wider than 768 px, so the strip will then scroll there at the default text size.
- The header's row isn't pinned yet. That waits for the bars of round 3 (Issue 110, item 6).
