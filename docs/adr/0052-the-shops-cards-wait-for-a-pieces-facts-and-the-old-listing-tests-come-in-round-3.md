---
status: accepted
---

# The shop's cards wait for a piece's facts, and the old listing's unit tests come in round 3

Slice 37 is the shop and its cards. Lesson 49 builds the parts of it that Medusa's own products can feed:

- The prices of a row of cards share one line, also where a name takes two lines. Each card takes three of the grid's rows, and the card and its cell are subgrids, so the card's photograph, name and price sit in rows that the whole row of cards shares. The old store's `product-grid.tsx` does the same.
- A card shows the photograph that the operator put first in Admin, the lowest `rank`. Medusa 2.22.7 answers in that order, but its API reference doesn't promise it, so `toPiece` sorts.
- A shop with no pieces shows the one empty state, with the old store's words. Its look is `DESIGN.md`'s panel in a jute edge, which the old empty bag has and the old listing's empty state doesn't. The owner chose the panel on 1 December 2026.

The rest of the old card comes from a piece's facts: the badge, the craft and district, the count of a small batch, a sold piece's faded look, and a written description of each photograph. The old store keeps these facts in its catalogue module, slice 27, which comes in round 3. Medusa's product has none of them.

The shop's kinds of piece, its sort, its filters and its pages come in lesson 50, with slice 4.

## The old tests

- `tests/e2e/browse/listing.spec.ts` comes whole (ADR 0011). Its three tests of the grid's widths run. Eleven tests wait for slice 4, the kinds of piece for slice 37, and the small batch's card for slice 27.
- `revalidate.spec.ts`'s one-of-a-kind card waited for slice 37. It waits for slice 27 now, which brings the fact that a piece is one of a kind.
- The old `apps/storefront/src/components/listing/listing-page.test.tsx` (872 lines) and `search-page.test.tsx` (164 lines) come with slice 28, as the home's unit tests do (ADR 0046). They import the old catalogue read, its fixtures and a listing built on the catalogue answer, so they can't load before that answer exists. Until then `app/shop/page.test.tsx` is the store's own, and its empty case keeps the old one's words.
- `tests/e2e/browse/cards.spec.ts` is the store's own: at 360, 640 and 1,024 px the prices of each row share one line.

These old test lines change, and this ADR is their reason:

- `listing.spec.ts`'s `cards()` finds the main's articles. The old one finds them inside the shop's form, which slice 4 brings with the filters and sort. That lesson puts `locator("form")` back.
- `listing.spec.ts`'s second page asserts that the seed fills more than one page, where the old case skipped itself when it didn't. ADR 0011's guard refuses a skip that the run decides. With this store's six pieces that skip would hide the case for good.

## Considered options

- Build what Medusa's products can feed now, and leave a piece's facts to slice 27, chosen.
- Keep the craft and district in each product's metadata now. Admin's metadata fields check nothing, and slice 27 would replace them.
- Bring slice 27's module forward into round 2. That is four slices of round 3: the module, its route, its workflow and its seed.

## Consequences

- Issue 28 stays open for the card's facts and the old repo's Issue 463.
- Just in at the stall uses the same grid, so its prices line up too.
- The bag's empty state takes the same `EmptyState` in lesson 53, so the store has one look for an empty page.
