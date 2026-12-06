---
status: accepted
---

# The buy row reads Medusa's count at each request, and turns to View bag once the bag holds it all

Since lesson 72 the stall refuses a piece beyond its stock, but the buy row learns that only from a press. The old store's buy row knows the stock before any press: once the bag holds every piece that can be bought now, its button is an outline "View bag" link. The old store reads that stock from an availability route of its own, which also knows a piece's nature (one of a kind, a small batch, made to order) and other shoppers' payment holds. Both come with the store's own catalogue, slice 27 in round 3.

- A piece's page reads the stock of its variants at each request, beside the bag: the Store API's product list with `+variants.inventory_quantity`, as Medusa's guide "Retrieve Product Variant's Inventory in Storefront" shows. It is never cached. The piece itself stays in the cached read.
- `availableOf` turns a variant into what the stall can sell now by the rule Medusa's cart applies (`prepare-confirm-inventory-input` in `@medusajs/core-flows`): a count for a variant Medusa counts, none below nought, and null, nothing caps it, for a variant it doesn't count or one that takes backorders.
- `holdsAllAvailable` asks whether the bag holds that count. A piece the stall has none of keeps Add to bag, and its press shows the stall's refusal, until the stock line says Sold out (slice 27, Issue 177's item 4).
- A stock read that fails is reported and reads as null: Add to bag stays, and the stall still decides at the press.
- When the View bag link takes the place of the button just pressed, the focus moves to it, so a keyboard or screen reader user doesn't land at the top of the page.

## Considered options

- Medusa's own count, read live, chosen. It needs no route of the store's own, and its rule is the cart's own.
- Counting in the cached piece read. Rejected: the backend drops the catalogue when a stock level changes (ADR 0051), but an order holds its pieces by a reservation, whose events the storefront's revalidation doesn't hear. A cached count would stay wrong for up to an hour after each order.
- The old availability route now. Rejected: it reads a piece's nature and payment holds, which come with slice 27 and the payment hold.

## Consequences

- The old `holdsAllAvailable` cases give a count where the old ones give a state, and the old made-to-order case is a piece the stall doesn't count. They take the old shape back with slice 27.
- The old `tests/e2e/bag.spec.ts` open a piece by its stock line, "1 left in this batch", so its View bag cases wait for slice 27. The store's own buy row cases in `product.spec.ts` stand in until then.
- A piece's page asks Medusa twice at each request, for the bag and for the stock. Both run side by side.
