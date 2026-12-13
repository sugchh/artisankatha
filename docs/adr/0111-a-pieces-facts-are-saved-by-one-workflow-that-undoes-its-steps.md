---
status: accepted
---

# A piece's facts are saved by one workflow that undoes its steps, behind an Admin route

Slice 30 in round 3. Lesson 102 gave a piece's facts a table of their own, `product_details` in the catalog module (ADR 0109), and nothing could write it but a test. The old store saves the facts through one Medusa workflow behind one Admin route, which its Listing details widget calls. This ADR brings that workflow and that route, and has the cash rule read what they save.

## The workflow

`apps/backend/src/workflows/catalog/upsert-product-details.ts` is the one way to save a piece's facts. The route runs it, and so will the seed (slice 34). A save replaces the facts: a fact it leaves out goes back to its default, as in the old store, so the facts form sends every fact. Its steps, in order:

1. Medusa's `acquireLockStep` takes the piece's lock, so one save of a piece runs at a time. Without it, a save that failed could put back facts it read before another save wrote, and undo that save too. Medusa's `releaseLockStep` gives the lock back after the SKUs.
2. Medusa's `useQueryGraphStep` reads the product, with `throwIfKeyNotFound`, so a product that doesn't exist answers 404 and no row is written for it.
3. `validate-product-details` checks the facts with the shared `ProductDetailsV1`. The route checks its body with the same schema, but a script or a test can run the workflow without the route. It writes nothing, so it has nothing to undo.
4. `upsert-product-details` updates the piece's one row, or makes it. Its undo puts the row's previous columns back, or deletes the new row.
5. For a new row, Medusa's `createRemoteLinkStep` links it to the product. Its undo dismisses the link.
6. `write-variant-skus` writes the SKUs the operator set on the piece's own variants, in one call of the product module. Medusa's unique index on a variant's SKU is the one rule: a SKU that another variant holds answers the shared `sku_taken` refusal, 409, in the operator's words. A variant of another product answers 400, and a save that names no variant writes nothing. Its undo puts the previous SKUs back.
7. `refresh-catalogue` forgets the backend's copy of the pieces, then tells the storefront to drop its `catalog` tag (ADR 0110). A facts save emits none of Medusa's events, so the subscriber never hears it, and the workflow does the subscriber's work itself before the route answers. `refreshCatalogue` in `modules/catalog/load.ts` holds the order, forget first, for both. It never throws, so a Redis or a storefront that is down never undoes a save.

A step that fails makes Medusa run the undo of each step that ran. So a refused SKU leaves the facts, the link and every SKU as they were: the old store's case "refuses a SKU another piece holds with the shared copy, and saves nothing" proves it for a new row, and the store's own case proves it for a row that had facts.

## The route

`GET` and `POST /admin/products/:id/details`. Medusa lets only a signed-in Admin user reach a route under `/admin`, before any of the store's middlewares read the body. Its middlewares refuse a NUL in the address or the body, which Postgres can't keep (ADR 0099), then check a save's body against the shared `ProductDetailsBody`: the facts, and the variants whose SKU the operator is setting. Both methods answer the shared `ProductDetailsDTO`: the piece's id, its variants with their SKUs, and its saved facts, or null before the first save. A row that the schema no longer accepts reads as null, so the form starts again from the defaults. The old answer also carries the readiness and the photographs, which come with the publish gate (slice 32). Every Admin user may save until Admin roles come (slice 76).

The body keeps the old store's rule for a key the schema doesn't name: zod drops it. The facts form sends the schema's keys, and the typecheck holds it to them.

## The cash rule reads the facts

Since lesson 95 every piece allowed cash on delivery, since no piece had facts. Now `refuseCash` reads each line's piece and its saved `cod_eligible`, on the store's own cash route and in the check Medusa's completion runs before an order, which Medusa's own routes reach too. Neither read of the cart before it holds the facts, so the rule reads the cart itself, with one Query, on both paths.

A piece with no facts takes the facts' default, cash allowed, as the catalogue route reads it (ADR 0110). The old store refuses cash for a piece without facts. That rule comes with the publish gate (slice 32), which keeps a piece without facts out of the shop, once the seed gives every piece its facts. Until then the old rule would refuse cash for every piece of the seed.

## The tests

The old `contracts/product-details.test.ts` and `http/product-details.spec.ts` come whole. Their cases for the readiness and the photographs wait for slice 32, and the ones that read the craft for slice 41. Their lines that gave a fact a source are gone (ADR 0112). The store's own cases cover what the route does now: its first read, a save through the schema with one row across saves, a SKU set and a variant of another piece refused, the earlier facts put back when the SKU is refused, a stranger refused before the body is read, and a NUL or a fact off the list refused. The cash specs gain a case on each path, the store's route and Medusa's own completion.

The integration helper `createPiece` saves a piece's complete facts through the workflow, as the old helper does, and `details: null` saves none. The old cases that waited for "slice 30" now run, or name the slice that runs them: the product route's (32) or the craft's and place's (41).

## Considered options

- The facts in Medusa's product `metadata`, written by Medusa's own product update. Turned down in ADR 0109.
- One step that writes the row and the SKUs together. Medusa's product module and the catalog module each have their own database transaction, so one failure could leave half a save, and nothing would undo it.
- The SKUs first, then the facts, so the commonest refusal has nothing to undo. Either order needs both undos, and the old store's order lets a test show the facts put back.
- Checking each SKU before the write. Two saves at once could both pass the check; the unique index refuses the second.
- The old rule now, no facts and no cash. Every piece of the seed would lose cash on delivery until the seed writes facts.
- A strict body that refuses an unknown key. The old store drops it, and the form can only send the schema's keys.
