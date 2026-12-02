---
status: accepted
---

# The storefront pages the whole stall until the catalogue route, and the seed is the old catalogue

Slice 4 sorts, filters and pages a listing from its address. The old store does it in the backend: its `GET /store/catalog` loads every shown piece, then filters, sorts and pages them in memory (its ADR-27), behind a contract in `packages/shared` (`CatalogQuery` and `CatalogResult`). That route needs the store's own catalogue module, slice 27, and is slice 28. Both come in round 3.

## The storefront works a listing out over one cached read

The owner chose on 1 December 2026, at about 16:25, to do the same work in the storefront until then:

- `lib/data/pieces.ts` reads every published piece in one `"use cache"` entry under the `catalog` tag, newest first, up to 500 pieces. Past 500 it logs `stall_larger_than_one_read` and shows the newest 500.
- `readCatalog(query)` works the page out of that entry with `resolveCatalog` (`lib/catalogue.ts`), a pure function. Its query and its answer use the old contract's names (`page`, `cards`, `total`, `page_size`, `page_count`), so the pages that read a listing change nothing when the route arrives. Lessons 51 to 53 add the kinds of piece, the order and the filters to the query.
- Every address shares the one entry. `/shop?page=7` or `/shop?utm_source=x` costs Medusa no read, which answers the old repo's Issue 667: there each new query string was a new cache entry, and each entry loaded the whole catalogue from Postgres.
- Just in reads the shop's first page, the same entry.
- "Newest" is the moment Medusa saved a piece, then its handle. The old store sorts by the day a piece's batch arrived first; batches come with slice 36.
- A page past the last is not found, as in the old store.

The address is read by `parseListingParams` and written by `listingSearch`, in `packages/shared/src/catalogue/facets.ts`, the old module's path and behaviour. They are plain functions where the old ones are zod schemas, so the shared package still has no dependency (ADR 0031), and a Client Component can import them without zod.

## The seed is the old store's catalogue

The owner chose on 1 December 2026 the whole old catalogue for the seed: `apps/backend/seed/catalogue.json` (73 pieces) and its 182 photographs, 25.3 MB, copied unchanged. `seed-demo.ts` makes the four categories and the 14 item types, and each piece with all its photographs in order, its category, its type and its price. The saree with two prices gets one variant for each. The rest of a record (craft, district, stock, parcel, GST) waits for slice 27. Stock stays unmanaged, since the browser tests buy pieces on every run. The seed adds the pieces one at a time from the catalogue's last, so each has its own moment and the shop's newest-first order is the catalogue's order.

## The old tests

- `packages/shared/src/catalogue/facets.test.ts` comes whole. Its import of `CatalogQuery` and the one line that parses a cut search with it wait for slice 28's contract. The test says so where the line was.
- `listing.spec.ts`'s second-page test runs. The other slice 4 tests need the kinds of piece, the order or the filters.
- `control-edges.test.tsx`'s case for a Previous with no page to go to runs. Its case for a filter pill waits for the filters, and loses the `@ts-expect-error` above its pagination import, which exists now.
- The canonical rule's two listing rows and `listingMetadata`'s first case, and the old `pageWindow` cases, come word for word into files of the store's own. The rest of those old files import the old catalogue answer's fixtures.
- `revalidate.spec.ts` edits the old journey's basket again, `pink-rim-round-lidded-basket`, which the seed now has. It is on the shop's first page, which the journey watches. The scarlet spectacle case of ADR 0051 is on the third.

## Considered options

- The storefront over one cached read, chosen.
- Medusa's product list for each address, with `order`, `offset` and `limit`. Each address would be its own entry and its own read, as in Issue 667. And the Store API can't sort by a variant's price, which its pricing module works out for each region when it answers: Medusa's docs build a search index to sort by price, and Medusa's own Next.js starter sorts in the storefront.
- Slice 28's route now, without slice 27's facts: round 3's work, about two lessons more.
- For the seed: 73 pieces with only their first photographs (10 MB), or 30 pieces. The piece's page brings its gallery in lesson 54, and the old tests count the full catalogue's diaries and categories.

## Consequences

- The repo grows by 25.3 MB of photographs, once.
- Every browser test run and every speed budget run seeds 73 pieces.
- When the catalogue route comes, `readCatalog` reads it and `resolveCatalog` moves to the backend, where the old resolver's tests run.
