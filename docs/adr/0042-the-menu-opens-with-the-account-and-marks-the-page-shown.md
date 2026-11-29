---
status: accepted
---

# The menu opens with the account, and marks the page shown

After lesson 42, a phone's menu held the lockup, Close and one row, New in. It didn't say who was signed in, and it didn't say which page the shopper was on. `DESIGN.md` asks for both: the menu opens with the account's row, and the row of the page shown is set at 700 with `aria-current="page"`.

From lesson 43:

- `components/layout/menu-sections.tsx` draws the account's row on the server: "Sign in" with the person icon, or the header's mark beside the first name over "Your orders, addresses and details". It reads `readHeaderAccount`, which React's cache shares with the header's section, so the row costs no second read in a render.
- The row awaits `connection()` before it reads the cookie, as the header's section does. Its `Suspense` fallback is an empty row at the same 48 px, never "Sign in".
- `site-header.tsx` hands the row to `MobileNav` as a prop, `account`, and the drawer puts it above the navigation. The drawer's code, fetched on demand, reads no cookie of its own.
- `lib/current-nav.ts` comes from the old store unchanged but for its comments. It ranks each row against the path and the query: the row's own path first, then a section (a path prefix that ends in `/`, so `/crafts/` takes `/crafts/kantha` and not `/craftsman`), then the row whose link sets more of the query. `NavItem` gains the optional `section` that it reads.
- The drawer reads the address with `usePathname` and `useSearchParams`. It renders only in the browser, after a press, so neither hook runs on the server.

The old tests come in, and two of their lines change, because they name the old store's modules and not what the menu does:

- `menu-sections.test.tsx` stubs `@/lib/data/bag`, where the old test stubbed `@/lib/data/cart`, as `session-links.test.tsx` does since ADR 0038. Its stub for `@/lib/data/catalog` stays: the menu's crafts will read the catalogue in round 3, and Vitest ignores a stub that nothing imports.
- `current-nav.test.ts` reads `MENU_NAV`, where the old test read `primaryNav(true)`, the header's row with the Blog on. This store has no header row yet. Lesson 47 brings the row and `primaryNav`, and puts the old line back. Five of its six cases wait: two for the crafts (slice 41), one for Gifts under ₹1,000 (slice 4), one for the kinds (slice 37) and one for the Blog (slice 70).

## Considered options

- The row from the server as a slot, chosen. The cookie stays on the server, and the drawer's file holds no account code.
- Read the account in the drawer, through a route handler that the drawer fetches when it opens. The row would appear after the menu opens, and the account would cost a second request.
- Pass the account's data, not the drawn row, as a prop. The drawer would need its own copy of the row's markup and of `AccountMark`, in the browser's code.
- Mark the page shown on the server. The header is the same for every page's request, so the server would have to read the path in the root layout, and the layout can't see the query.

## Consequences

- Every page's server render draws the account's row, though the drawer is closed. The read is the header's, so it costs only the row's markup in the page's data. That data now holds the shopper's first name on every page they open, where the header held only the initial. A script added to the store later, such as analytics, could read it there.
- A row of the navigation is marked when the page is its own, whatever the query holds, so New in stays marked on `/shop?sort=price_asc`.
- When the kinds of piece and the header's row come in lesson 47, `current-nav.ts` needs no change: the header's row calls the same function.
