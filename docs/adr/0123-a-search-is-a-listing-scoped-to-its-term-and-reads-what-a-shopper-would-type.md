---
status: accepted
---

# A search is a listing scoped to its term, and reads what a shopper would type

Slice 42 in round 3. The store had no search: no field in the header, no page, and no term in the catalogue route. The old store has all three. This record says how the search works here, what it reads, and where it parts from the old one. The owner chose on 15 December 2026 what a search looks at, and where Shop by type stands on a phone's search.

## How it works

- `GET /store/catalog` takes a term, `q`, beside a listing's filters, and answers as it answers any listing: one page of cards, the counts and the facets over what the search found (ADR 0110). So a search has the shop's filters, its sort orders and its pages, and every link and field of it keeps the term.
- The backend reads the term against a search text made once for each piece when the catalogue is loaded, and kept with the piece's copy in Redis. A piece is found when its text holds every word of the term, folded: no case, no accents, no punctuation. Nothing is guessed: no stemming and no fuzzy match. The two or three spellings shoppers use for the store's own words, such as "sari" for saree, are a short list in `packages/shared/src/vocab/spellings.ts`, and one joins it with the owner's approval.
- A search with no match offers the craft the shopper probably meant, "Did you mean Kantha?" for "kanta", when that craft has a piece for sale. It weighs only the words that no piece holds, and never a spelling of an item type.
- `/search` has three states. Before a term it is the start: the page's own field with the focus, the crafts as pills with their counts, what a search covers, and Shop by type. With a term it is the listing. With no match it is a page of its own. No state is indexed, and the links of each are followed.
- The header has the field from 1,024 px and an icon that leads to `/search` below it. The not-found page has a field too. Each is a plain GET form, so a search works with no script (ADR 0057).

## What a search reads

- What the old one reads: the title, the subtitle, the craft, the item type by its singular and plural, the district, the cluster and the SKUs.
- And by the owner's choice a piece's kind, its materials and its state. On the store's 73 pieces "textiles", "paper", "wood" and "bengal" found nothing, though the header's navigation says Textiles.
- A craft's other spellings and its name in its own script count as whole words only. The old store matched a part of one, and since Sabai is also "natural-fibre basketry", "basket" found its six trays and its hat beside the six baskets.
- A term with no word in it, such as "!!!", finds nothing. The old one answered it with the whole stall.

## Where it differs on the page

- The count in a field's hint, "Search 73 pieces, crafts or districts", is a text over the empty field and not the field's placeholder. The count streams in after the field. As a placeholder it made React draw the input again, and a word typed by then was lost.
- On a phone the start covers the screen, as in the old store, and Shop by type stands last on it, after the crafts, by the owner's choice. From 768 px it stands under the header, as on the shop. The row is written twice and a width shows one, so the focus never moves against the eye.
- A filter on a search that finds nothing at all answers with the page for no match. The old one said "No pieces match these filters" of a word no piece holds.
- The words to try are the stall's first two crafts with a name of one word, since the sentence says "Try one word".
- A craft whose last piece has sold is never offered by "Did you mean". The old one offered it, and its search found nothing either.
- The mark that clears a field is a dust cross, where Chromium and Safari draw a blue one (DESIGN.md, the Browser Surfaces Rule).
- An address that holds a NUL, or a term whose 120th letter is half an emoji, is cleaned before the backend is asked. Both gave the old store's error page (its Issue 668).
- Admin's facts form shows each craft's other spellings under its name, in place of the old form's box to search five crafts.

## What every listing gains

- The old end panel after the last piece of the shop and of each kind of piece: the pieces that wait outside the filters, the rest of the stall, or the crafts.
- The four newest pieces of a listing whose filters leave none, at every width (ADR 0073).

## Old cases

- `lib/search.test.ts`, `spellings.test.ts`, the resolver's search cases and the two catalogue route cases come whole. `search.spec.ts` comes with one part changed: the old craft rail is Shop by type here, on the start too.
- The old `listing-page.test.tsx` and `lib/listing.test.ts` test one component and its helpers that this store has as pages of their own. Their cases are in the tests of the shop, of a category, of a craft and of the search, and in this store's `lib/listing.test.ts`. The ones that pinned a value the answer doesn't list went with ADR 0062, and those of a craft's sold pieces with ADR 0120.
- `search-form.test.tsx`: its three cases of the placeholder read the hint's text, for the reason above. Its case of the field's height is a line of the browser test. The forms stand in a `<search>` element where the old ones had `role="search"`: the same landmark.
- `tests/e2e/browse/listing.spec.ts`: the store's own case of a filter that matches nothing expects the four newest pieces, where it expected no card.

## Considered options

- A search index, in Postgres or beside it. It ranks, and it finds misspelt words, for thousands of pieces. The stall has 73, the backend holds them all already, and a search of them takes a few milliseconds.
- Each search asked of the backend afresh, with no copy in the storefront. Every read of the catalogue is kept for an hour under one tag (ADR 0050), and a search is one more of them. Next.js keeps its newest entries up to a limit of memory, so a flood of made-up terms can push out other listings, which are then read again.
- Suggestions under the field as the shopper types. It needs an island on every page, and the owner's design has none.

## Consequences

- A new fact a shopper would type joins one list of words, `searchTextOf` in `apps/backend/src/modules/catalog/shape.ts`.
- The answer gains two keys, and the copy of the catalogue one, so the backend and the storefront go out together. A copy an older backend wrote fails its schema and is loaded afresh.
- The Blog's piece picker (slice 72) can match its pieces with the same words.
