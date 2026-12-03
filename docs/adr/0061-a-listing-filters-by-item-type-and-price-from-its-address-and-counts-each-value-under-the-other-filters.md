---
status: accepted
---

# A listing filters by item type and price from its address, and counts each value under the other filters

Until lesson 57 a listing read two things from its address: the sort order and the page. The shared package already read `type`, `price` and `craft` (lesson 50), and nothing used them. The old store filters a listing by three facets: item type, craft and price. Each value comes with a count, and a value with no pieces stays in its place, disabled, at 0 (its ADR-150).

From lesson 57:

- A piece's item type is its product type in Medusa, as in the old store: the type's name, such as "Spectacle case", and the name made into a key for the address, `spectacle-case`, by the old `slugify`. The seed gives each piece its type since lesson 50. The stall's one read asks for `*type`, the whole relation, as it does for the categories.
- A piece without a type, or with a type whose name keeps no letter or digit in a key, has no item type. It is in no type's count and leaves any listing filtered by type. Its price still counts.
- The price bands are the old store's four, `PRICE_BANDS` in `packages/shared/src/vocab/index.ts`, with the old test's two cases: under ₹1,000, ₹1,000 to ₹2,999, ₹3,000 to ₹9,999, and ₹10,000 and over.
- `lib/catalogue.ts` filters. Values ticked in one facet widen the listing: a piece passes when it holds any of them. Facets narrow it: a piece must pass every facet. So `?type=saree&type=stole&price=under-1000` is the sarees and stoles under ₹1,000.
- `CatalogResult` gains `facets`, the old contract's name. A value counts the pieces it would show under every other facet's filter but not its own, so a ticked value never hides its neighbours' counts. A value that any piece in the listing holds stays, at 0 when the other filters leave it none. Item types come with the most pieces in the listing first, whatever the filters, then by name. The bands always come four, in price order.
- One definition of each facet, the value a piece holds, is read by the filter and by the counts. The old resolver has the same table.
- Each page's link keeps the filters, and so does a sort: the listing's form holds the address's filters as hidden fields until the filters' boxes take their place.
- The canonical and robots rule doesn't change: a listing with a filter in its address points at its bare path and asks not to be indexed (lesson 50).

## The slice is four lessons

The old store shows the facets as checkbox rows with their counts: under a Filters pill below 1,440 px, beside the cards from 1,440 px. A ticked value shows as a chip that removes it. A Filters sheet counts what it will show before the shopper applies it. That is too much for one lesson of 45 minutes, so the filters are four:

1. Lesson 57: the address filters, and the answer counts. Nothing on the page changes until a shopper types a filter into the address.
2. Lesson 58: the facets' checkbox rows in the listing's form, with their counts, the Filters pill as a disclosure that works without a script, and the side panel from 1,440 px.
3. Lesson 59: the chips, "Clear all filters", and the empty result.
4. Lesson 60: the Filters sheet with its live count, and a ticked box that applies at once from 1,440 px.

## The old tests

- `packages/shared/src/slug.test.ts` comes whole, and the price bands' part of `vocab/index.test.ts`. The rest of that old file tests lists that come with a piece's facts in round 3.
- The old resolver's tests are the backend's, and come with round 3's catalogue route. Five cases in `lib/catalogue.test.ts` are its cases for the type and price facets, over a stall of the store's own.
- No old browser journey can run yet: each one opens the facets. They stay marked for slice 4, and so `CONSTRAINTS.md`'s count of cases that wait doesn't change.
- The store's own tests: two cases for a piece's type, one for the stall's read, two in the shop's page test, and one browser case that filters by a price band and by an item type.

## Considered options

- The product type in Medusa, chosen. The old store reads `type.value` from the same field, so the operator's way of setting an item type stays the same. A category for each type would mix two lists the old store keeps apart, and a field in a piece's metadata has no list in Admin to pick from.
- Counting over the cached stall in the storefront, chosen, as for the categories and the sort (ADR 0053). Medusa's list of products can filter by a type's id, but it counts no facet: each count would be a read of its own.
- Medusa's search route, `POST /store/search` (from 2.21.1), which answers with a search engine's facets. It needs the Search Module, an engine behind it and an index opened to the store with `configureStoreSearch`. The store runs none of them, and round 3's catalogue route decides where the counts live.
- The counts with the boxes, in lesson 58. The page's read would change twice. The old contract carries the counts in the listing's answer, so they come with the filters, and lesson 58 changes only what the page draws.
- A sort that drops the filters until lesson 58. Two hidden fields keep them, and the store is never wrong in between.

## Consequences

- A piece the operator saves in Admin without a type is in no item type. Admin sets it under Organize, Type.
- An address with a value no piece in the listing holds, such as `?type=saree` on Home and living, lists nothing, and the page says "No pieces here right now". Lesson 59's empty result says which filters matched nothing and clears them.
- The craft facet waits for the crafts (slice 27), and the count's noun for one item type ("9 diaries", the old ADR-164) waits for the type's plural in its metadata.
- A stall of 500 pieces is counted once for each facet on each request: two passes over the list, each a few lines of plain JavaScript, after the one cached read.
