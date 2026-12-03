---
status: accepted
---

# Sort is a menu from 1,440 px, and the menu shows the new check before it closes

Since lesson 54 the Sort pill opens a bottom sheet at every width (ADR 0058). `DESIGN.md`'s Sort, and the old store, open a menu under the pill from 1,440 px, the width from which the facet panel will stand beside the grid.

From lesson 55:

- `lib/media-query.ts` holds `useMediaQuery`, the old store's hook, and `WIDE_SCREEN`, theme.css's `xl` as a query: `(width >= 90rem)`. A test reads theme.css, so the two can't drift apart.
- The pill's island asks that query in place of lesson 54's flag for hydration. The hook answers null in the server's HTML and while the page hydrates, so the island returns the server's disclosure until then, as before. After that it answers true or false, and follows the window as it resizes.
- The button says what it opens: `aria-haspopup="menu"` from 1,440 px, `"dialog"` below.
- The menu is shadcn's Dropdown Menu on Base UI's Menu (the owner chose shadcn for parts with behaviour on 29 November 2026). Its CLI writes 15 parts; four stay, rewired by `DESIGN.md`'s Sort with `menu-styles.ts`, the classes the server's list already wears.
- The menu is a module of its own, `components/listing/sort-menu.tsx`, beside the sheet's `sort-picker.tsx`. The island fetches the one its width needs, on the first reach for the pill. The old store keeps both in one module, so a phone's first press fetches the menu's code too: measured on the rehearsal's build, that is about 24 KB gzipped a phone never runs.
- The menu opens on the chosen sort order, as a native select does, so the arrow keys start from it (the old store's `startOnChosen`).
- A press on another sort order moves the check at once and asks the router for the new address. The menu closes 300 ms later, and the focus goes back to the pill. A second press in that time asks for its own address, and the router shows the later one. A press on the chosen order closes the menu at once, since nothing changes. The sheet below 1,440 px closes at once, as in lesson 54.
- Tab and Shift+Tab close the menu, and the focus goes back to the pill. Base UI moves the focus out of a menu only through its own `Menu.Trigger`, and the pill is a plain button in the page's first load. Without this, Tab left the menu open with the focus on the page behind it (measured), and the old store has the same gap.
- A window that crosses 1,440 px while the list is open closes it. The next press opens the other one.
- The menu fades in over 100 ms and out over 150 ms, in place, and not at all with reduced motion.

## Why the menu waits 300 ms

The `menu` guide of `modern-web-guidance` asks a checkable item to "wait about 300 ms before closing so the changed check mark is visible". The old store closes at once. The owner chose the wait on 3 December 2026. The router's request starts at the press either way, so the wait doesn't delay the new order: on the rehearsal's build the cards changed order 20 to 35 ms after the press, behind the open menu.

## Why the fade is shorter than the old store's

The old menu fades over 200 ms. The same guide asks for under 150 ms, faster on the way in, and nothing under reduced motion. `DESIGN.md` names no time for the menu.

## The old tests

- `tests/e2e/browse/listing.spec.ts`: "from 1440px Sort is a menu under its pill, by pointer and by keyboard" runs, word for word. With it, every old case of the slice's Sort runs. A case of the store's own adds Tab and the second press.
- `CONSTRAINTS.md` counts 111 cases that wait, where it counted 112.

## Considered options

- Wait 300 ms, chosen by the owner.
- Close at once, as the old store.
- Draw both the menu and the sheet, and hide one with a CSS breakpoint. Each is an overlay with its own focus rules, mounted only after a press, so a CSS rule alone can't pick which one opens.
- A native `popover` with `focusgroup`, as the guide builds a menu. `focusgroup` is in Chrome and Edge 150 only, and the fallback is script of the store's own for keys that Base UI already handles.

## Consequences

- The island's code grows by the hook and a second loader. The menu's code is fetched on demand and is in no page's first load.
- After Tab the focus is on the pill, one step before where the guide puts it (the next element after the pill). The shopper presses Tab once more.
- The chevron and the pill's focus ring, `focus-open`, already follow `aria-expanded`, so they serve the menu with no change.
