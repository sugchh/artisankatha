---
status: accepted
---

# A piece's page states its stock from Medusa's count, until the catalogue knows the piece's nature

The old store writes a stock line under a piece's price: "3 left in this batch" beside a rani dot while five or fewer are left, "In stock" beside a neem dot above that, and "Sold out" beside a ring, with no buy row, at none. It writes the line from a piece's nature (one of a kind, a small batch, made to order), which its own catalogue keeps, and from its availability route. The catalogue comes with slice 27 in round 3. The old `tests/e2e/bag.spec.ts` opens every piece by this line, so without it none of the file's 25 cases could run in round 2. On 7 December 2026 the owner chose to bring the line forward (Issue 179's item 1).

- `stockLine` in `lib/piece.ts` writes the line from what the stall can sell of the variant (ADR 0076): the count in digits at five or fewer, "In stock" above five, "Sold out" at none, and no line where nothing caps the variant or the count couldn't be read. Five is the old business record's ceiling (`small_batch_show_count_max`, ADR-151). It is a constant here until the record comes in round 3.
- Every piece reads as a small batch. 71 of the seed's 73 pieces are one. The seed's one-of-a-kind turtle is sold, so it reads "Sold out" where the old store says "This piece has found a home". The made-to-order bedspread is counted in this seed, so it shows a count where the old store shows none. Both get their own line with slice 27.
- A sold-out piece shows no buy row, as in the old store. This fixes Issue 177's item 4, where it offered Add to bag and refused the press. The rest of the old sold page (the muted price, the line above it, the way on to more of its craft) needs the craft, so it comes with slice 27.
- `availableOf` now reads a counted variant whose answer has no count as unknown, `null`, where ADR 0076 read it as nought. Medusa writes a count on every variant it counts (`wrapVariants` in its variant-inventory middleware), nought for one without a stock level, so a missing count is a read that lost the field. Since nought now takes the buy row away, reading it as nought would show every piece as sold out.
- A piece's page reads the stock for every visitor, not only for a shopper with a bag (ADR 0076), since the line is for everyone. It is still never cached.
- The old `bag.spec.ts` comes whole. Its one case that needs only the line runs: a press with the page's scripts blocked. The others wait for their slice (ADR 0011). The old reset of the CI customer is left out, since this stack signs in a new shopper for each case. The journey changes a basket's stock through Admin, which drops every page's cached catalogue, so it is a Playwright project of its own between the browse projects and the revalidation journey, as in the old store. The old journey's basket must be one no other journey reads, but the store's own cash order in `pages.spec.ts` bought it at each width, which left none after the journey set one. That order now buys a keepsake basket no journey reads.

## Considered options

- Medusa's count with every piece read as a small batch, chosen. One small function, no new route, and the old browser file can start running now.
- The piece's nature from Medusa's product metadata, written by the seed. Rejected: slice 27 keeps it in a module of the store's own, so the metadata would be a second home to move out of later.
- Waiting for slice 27, with "3 available" beside the quantity stepper meanwhile. Rejected by the owner: the old browser file would wait all of round 2, and a sold-out piece would keep offering Add to bag.

## Consequences

- Every visit to a piece's page costs one uncached Medusa read more than before, also for a visitor with no cookie. The old store pays the same. A flood of visits costs a read each until a rate limit stands in front of the storefront: an Issue item.
- ADR 0076's last two consequences change. `bag.spec.ts` no longer waits for slice 27 whole. A visitor without a bag now costs a stock read too.
- The old product-page cases for the line, which read a piece's facts, still wait for slice 27. The store's own cases stand in, in the old cases' words.
