---
status: accepted
---

# The filter sheet counts its ticks at a route of the storefront, over the cached stall

Since lesson 60 the filter sheet's button reads "Show pieces", with no number, so a shopper learns what their ticks show only once they apply them, and a choice that matches nothing loads an empty page. The old store counts as the shopper ticks: its sheet asks the storefront's `GET /api/listing-count`, which reads the would-be result with the listing's own rules. The button names it, "Show 9 diaries", or reads "No pieces match", disabled, and a polite status says it again. A line beside the sheet's title names the listing and every piece it holds (DESIGN.md, Filters).

From lesson 61:

- `GET /api/listing-count` answers `{ "total": 9 }` with `Cache-Control: no-store`. It takes the listing's category, if it has one, and the ticks: `?category=home-and-living&type=diary&price=under-1000`. It counts with `readCatalog` over the cached stall (ADR 0053), the read the page draws with, so its number is the page's count once the ticks apply. The browser never asks Medusa.
- A category counts only when it has a page: Medusa lists it, and the operator keeps it public. Every other one gets 404, and no piece is read. The check matters because a stall piece carries its Private categories too, so without it the route would count pieces in a category no shopper can open. It reads the one cached list of categories that the category page reads, so an unknown handle asks Medusa nothing. A read that fails gets 503, logged as `listing_count_failed`.
- The sheet asks on each tick and stops the request before it, so the newest tick's answer names the button. While a count is on its way, the button keeps the last number and is marked `aria-busy`.
- The button reads "Show 9 pieces", "Show 1 piece", or "No pieces match", which is `aria-disabled`: it keeps the focus, and a press does nothing. When the count can't be read, it reads "Show pieces" and still applies the ticks. A status that only a screen reader hears says the button's words once each count lands.
- The line beside the title reads "Home and living, 34 pieces", and on the shop "73 pieces": every piece the listing holds before any filter. A page with filters reads its listing once more without them. A page without filters has the number already.
- The rules live in `lib/listing.ts` with cases: `showPiecesLabel`, `sheetContext` and `countAddress`.

## The old tests

- The old route's `route.test.ts` comes in over the store's two kinds of listing. Its cases for a craft page and a search wait for slices 27 and 42 (ADR 0011). The old case that refuses an unknown scope becomes one that answers 404 for a category with no page.
- The old journey "the filter sheet counts what it will show" comes in, with three changes. The sheet has no Craft group until slice 27. Under Diary it reads the price bands that stay at zero, where the old one reads the crafts. And it counts pieces, "Show 9 pieces", where the old one names the item type, "Show 9 diaries": that needs each type's plural (Issue 149, item 3).
- Lesson 60's journey now presses the button by its count, "Show 32 pieces". Its phone case asked for the two buttons side by side at the normal text size. With a count in the button's words, that depends on the number and the font, so the case now takes either side by side or a row each, as ADR 0064 allows, and still asks for each one's words on one line.
- `CONSTRAINTS.md`'s cases that wait go from 110 to 111: two old route cases wait, and one browser case runs.

## Considered options

- Count in the browser. The server would hand the sheet each piece's item type and price band, and the sheet would count them itself, with no request. That puts the listing's filter rule in the browser too, and the stall in every listing's HTML, which grows with the stall. Round 3 moves the catalogue into the backend with the craft, the search and the batch, and a count in the browser would follow each rule there.
- Answer the button's words, as the old route does: `{ total, label }`. The words are the sheet's, and the route needn't know them. With each type's plural, the sheet can name the type from its own groups.
- The old route's address, `?scope=category&handle=…`. The store has two kinds of listing, so a category, or none, says the same. The craft page and the search add their own parameter when they come.
- Check only the handle's shape, as the old route does (`SLUG_PATTERN`), and answer 400 for a bad one. Its backend's catalogue reads public categories only. This store's stall holds every category of a piece, Private ones too.

## Consequences

- The rows still count each value under the filters the address applies, not under the sheet's ticks (lesson 60's Issue, item 2). The route could answer each value's count too.
- A shopper who presses the button while a count is on its way applies the ticks they see, and the page counts them.
- The route is public and reads no cookie, so any visitor may call it. It reads the cached stall, which costs Medusa nothing after the first read, and its work grows with the ticks in the address (lesson 57's Issue, item 1).
