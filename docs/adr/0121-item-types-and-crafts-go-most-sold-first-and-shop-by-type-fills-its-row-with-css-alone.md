---
status: accepted
---

# Item types and crafts go most sold first, and Shop by type fills its row with CSS alone

Slice 41 in round 3, with Issue 262. The old store heads its browse pages with a rail of crafts. On 14 December 2026 the owner asked for the item types there instead, ranked by what sells, and approved the drawing.

## Most sold first

- The order of item types and crafts is: pieces sold in the last 90 days, then pieces for sale in the whole stall, then the name. It is one order everywhere: the rail, the menu, the home, the crafts index and the Filters.
- The owner chose on 15 December 2026 that an order counts from the moment it is placed, cash or online. A cancelled order doesn't count, nor a draft, nor a piece that came back. Issue 262 had said "paid". An unpaid cash order therefore moves the order until it is cancelled.
- `modules/catalog/sales.ts` counts pieces from Medusa's orders through Query, 500 orders at a time. It runs with the catalogue's load and is kept in the same copy (ADR 0110), so a sale shows within about two hours, and no order drops the shop's cache. When the orders can't be read, the pieces for sale decide until the next load, and the log says so without the query's values.
- No answer carries a number of sales. A tie is broken by the whole stall and never by the listing asked for, since a stranger could otherwise compare two listings and tell which types sold nothing.
- The load that follows the copy's hour is shared: requests that arrive together past the hour now start one load. Before this each started its own, against ADR 0110's words, and each load now reads orders too.

## Shop by type

- The rail stands under the header of the shop and of each kind of piece, in every filtered and sorted state. It shows as many types as fit, 12 at most, then All types, and never scrolls. Search gets it in slice 42; a craft's page has none, since its tiles would lead away from the craft.
- The home opens with the same row, over the plate, where the old store had its own. Issue 262 left the home out; the owner asked for it on 15 December 2026, after using the shop. The home shows each photograph once, and the row chooses last, since its tiles are the smallest: a tile takes its type's newest photograph that no other section shows, or its newest when there is none.
- The server writes each tile once, with the fewest tiles its row must hold for it to show, and a container query on the row's own width does the rest. No script measures anything, and a browser doesn't ask for the photograph of a tile that isn't shown. When one type alone would be left over, it shows in place of All types. A marked type the row has no room for takes the last place.
- All types opens every type A to Z, in a sheet below 768 px and a dialog from it, on the Base UI parts the store already uses. Its script loads when a shopper points at the button, and its photographs when it opens. With no script the button hides and the types take the row.

## Old cases changed

- `shell.spec.ts`'s "the craft rail heads the browse pages" is now this rail's case, and a craft's page has none. A new case waits for the search page (slice 42).
- The menu's rows name each craft with its district, where the old ones had "All crafts" and counts (Issue 263).
- `home.spec.ts`'s first case still waits for "How the stall works" (slice 46). Its lines on the home's row expect the old name, Item types, and a row that scrolls, so they change with it. The home's row has its own case in `type-rail.spec.ts`.
- The old `home.test.ts` comes in, its chooser as it was. The case that read a district the operator had confirmed is deleted (ADR 0112).
- The order of the facets: "most pieces first" holds where nothing has sold, which is what the old cases set up.

## Considered options

- Views in place of sales. It needs a count of what shoppers look at; the store's own orders need no tracking.
- A script that measures the row. It would draw the row twice and move it.
- The sales count in SQL. Query reads 5,000 orders in about two seconds on this Mac, once an hour; an Issue keeps the aggregate for a store that outgrows it.
- A subscriber that reranks at each order. It would drop the shop's cache at every sale.

## Consequences

- A listing's answer carries up to ten photographs for each type and craft, about 29 KB, kept in the storefront's cache. An Issue keeps the pages that don't need them.
- The check loads one more speed row.
