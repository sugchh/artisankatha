---
status: accepted
---

# The old home's unit tests come with the catalogue answer in round 3

From round 2 on, a slice is done when the old store's test files for it pass here, and a file comes in whole (ADR 0011). Slice 36, the home's sections, has three old test files. Lesson 45 brings one of them, the browser journey `tests/e2e/browse/home.spec.ts`. The other two come in round 3, with slice 28. The owner chose this on 30 November 2026.

The two files are the old `apps/storefront/src/lib/home.test.ts` (346 lines) and `apps/storefront/src/components/editorial/sections.test.tsx` (812 lines). Both are built on the old catalogue answer: its arrival batches, its craft and type counts, the places of its pieces and the home's content file. Their fixtures, the old `catalogue.fixtures.ts`, import those types from the shared package. This store reads Medusa's own products until slice 28 brings the old catalogue route and its contract.

## Considered options

- Bring the two files in round 3, with the answer they are built on, chosen. Until then, `sections.test.tsx` here is the store's own, and tests the two sections this store draws: the plate in the store's words, and "Just in at the stall".
- Bring `home.test.ts` whole now, with the old contract and fixtures it imports. That is about 450 lines of types and fixtures that no code fills yet, for 3 of the file's 20 cases.

## Consequences

- Slice 36 isn't done in round 2. It comes back with slice 28, and that lesson takes the store's own `sections.test.tsx` out for the old one.
- `home.spec.ts` comes whole. Its six rows of "Just in at the stall" run now. Its other 12 tests wait: 6 for slice 28 (the newest batch on the plate), 5 for slice 41 (the craft tiles) and 1 for slice 46 (the type rail, the craft tiles and "How the stall works" on one page).
- The browser tests' seed holds six pieces, so "Just in" fills two rows of three.
