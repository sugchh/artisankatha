---
status: accepted
---

# The catalogue route sorts, filters and pages at the backend, from one load it keeps in Redis

Slice 28 in round 3. Since round 2 the storefront worked a listing out itself, over one cached read of the whole stall (ADR 0053). The old store does that work in the backend: its `GET /store/catalog` loads every piece it may show, then filters, sorts, counts and pages them in memory, behind a contract in the shared package. This ADR brings that route, and supersedes ADR 0053's first part.

## The route and its contract

- `packages/shared/src/contracts/catalog.ts` holds the contract. `CatalogQuery` is what a listing asks: a category's handle, item type keys, price band keys, one of three orders and a page. `CatalogResult` is one page: its cards, how many pieces match, the page and the page count, the item type and price facets with their counts, and what it applied. The backend types its answer with these schemas, and the storefront parses the answer with the same ones.
- The contract grows with the lessons, as the facts table does (ADR 0109). The old store's search (slice 42), crafts and a craft page's sold pieces (41), arrival batches (34) and a post's pieces (72) join it with their slices. zod drops a key a schema doesn't name, so a larger answer still parses.
- The storefront reads a shopper's address leniently (`parseListingParams`) and asks the backend with a clean query, so the route is strict: `validateAndTransformQuery` checks the query against `CatalogQuery`, and an unknown order, a page below one, an empty value, a value over 100 characters or more than 20 values in one facet answers 400. The storefront drops what the backend would refuse before it asks, so no shopper's address meets the 400.
- The listing's numbers (`CATALOG_PAGE_SIZE`, `CATALOG_SORTS`, `CATALOG_QUERY_MAX`) live in `catalogue/listing.ts`, which imports no zod. The address's reader (`facets.ts`) runs in the listing's islands in the browser, and a number read from the contract carried zod into them: 112 KB of script, and zod's `Function("")` probe, which the store's security policy refuses. The browser suite's security case caught it.
- `apps/backend/src/modules/catalog/shape.ts` turns one product row from Query into the piece a listing shows, or into nothing. A piece shows when it is published, in the store's default sales channel, has a price in the store's region, and has a handle the store's addresses accept. Its card carries its lowest price, its first photograph, its stock nature from its facts (`small_batch` until the facts form records one, as ADR 0077 reads it), and its stock: Medusa's `getVariantAvailability` counts it at the stock locations linked to the sales channel. A variant whose stock isn't managed, or that takes orders past it, states no count, by the shared `sellableCount`, which the storefront's stock line calls too, so the two apps can't read a variant two ways. Only public categories count for a listing's scope. An item type's key stays its name made into a key, so every address the shop wrote since lesson 57 still works.
- `resolver.ts` works a page out over the shown pieces: the category, then each facet's filter, the order, then the page, and each facet's values counted under the other facets' filters. Its rules are the storefront's since round 2, and its cases moved with it.
- A listing never holds a sold piece, as in the old store. So the shop, its kinds of piece, Just in, the not-found page's and the empty bag's newest pieces and the sitemap leave a sold piece out. Its own page still opens, and says it has sold.

## One load, kept in Redis

Every listing address the storefront hasn't cached asks the route, so a script that makes up addresses would make the backend read every piece from Postgres each time (the old store's Issue 667, and this repo's Issue 30). The storefront asks from inside `"use cache"`, which can't read a request's headers, so a rate limit at the backend would see one address for every shopper. The owner chose on 13 December 2026 that the backend keeps its load:

- `load.ts` keeps one copy of the shaped pieces in Redis, through the client of `lib/redis.ts`, and each backend process keeps the copy it read in memory under the copy's generation. An address the storefront hasn't seen costs one small Redis read, the generation, and a filter in memory, never a Postgres load. Requests that miss together share one read and one load.
- The copy is checked as it is read back: each card against the shared `CatalogCard`, and the rest of each piece by hand, since the backend takes zod only through the shared package. A copy that isn't the shape this code writes, as after a deploy, counts as no copy, and the load takes its place.
- The change subscriber of ADR 0051 forgets the copy before it tells the storefront, on every event it hears. Forgetting moves a generation number on (`INCR catalog:<database>:generation`), and the copy lives under that number (`catalog:<database>:shown:v1:<generation>`). So a load that began before a forget writes a copy nobody reads, and the storefront's next read never finds what it was just told is old.
- The copy ends after an hour, as the storefront's entries do, since an order's stock change emits no event the subscriber hears. A piece that sells out leaves the listings within about two hours: the copy's hour, then the storefront's.
- The keys hold the database's host and name, so tests and rehearsals that point backends with their own databases at one Redis keep apart.
- Redis failing never fails a listing: the route loads from Postgres, and the warning names the error. A forget that fails leaves the old copy until its hour ends, and the storefront, told to drop its entry, keeps the old copy for its own hour: two hours at worst.

## A handle's length and script

A handle can become a cache entry in both apps, and Issues 124 and 200 asked for a cap. A handle is 100 characters at most (`HANDLE_MAX`), in the shared `ProductHandle` and the storefront's `isHandle`. Medusa takes a handle in any script; the store keeps the old store's rule, lower-case letters, digits and hyphens. The catalogue leaves out a piece whose handle breaks either rule, since its page could never open. The publish gate (slice 32) will tell the operator why.

## The tests

The old `contracts/catalog.test.ts`, `catalogue/availability.test.ts`, `resolver.unit.spec.ts`, `shape.unit.spec.ts` and `http/catalog.spec.ts` come whole. Their cases for the crafts, search, arrival batches, payment holds, the gate, the facts' save and a post's pieces wait for their slices, and the store's own cases cover the route as it is: the storefront's own resolver cases moved to the backend's resolver with its code. The old shaper's test builds a piece in one call with the stock in its context, and the resolver's fixture builder gets a craft from its key, since this shaper takes the stock from Medusa's helper. One waiting line of `http/catalog.spec.ts` reads a facts row's `district` loosely, so the backend's typecheck passes with and without Medusa's generated types. Neither change alters what a case checks once it runs.

## What waited for slices 27 and 28

Round 2 wrote "slice 27" and "slice 28" for the store's own catalogue as a whole. Their waiting cases and notes now name the slice that runs them:

- Slice 32, the publish gate, brings the catalogue's product route: a piece's facts, variants and similar pieces on its page, the bag's made-to-order line and cash for the whole bag, the stock words of a one-of-a-kind or made-to-order piece, the photographs' names, the structured data's variants and pre-order, and the old `product-page.test.tsx`, `gallery-viewer.test.tsx` and store-fields tests. Its answer is a piece's page, the same rule as the gate's.
- Slice 34, the seed's arrival batches: newest by the day a batch arrived, the home's plate, the batch's pill and a card's one badge.
- Slice 41, the craft pages: a piece's craft and place on its page, card and bag line, the craft facet (Issue 27), a craft page's sold pieces, and the old `home.test.ts` and `sections.test.tsx`.
- Slice 42, search: the search term in the contract, and the old `listing-page.test.tsx` and `lib/listing.test.ts`.

## Considered options

- A rate limit on the route by the shopper's address, chosen first and withdrawn the same night: behind the storefront's shared cache every request carries no address, so it would limit every shopper at once.
- Medusa's Caching Module, which caches `query.graph` in Redis and clears it from Medusa's events. It needs the `MEDUSA_FF_CACHING` feature flag in production, and a new module in `medusa-config.ts`.
- A copy in the backend's memory. A backend whose subscribers run in a worker process would never forget the server's copy.
- The old card whole, with its craft, place, arrival day and badge inputs, filled with stand-ins until their slices. Stand-ins would reach shoppers' pages.
