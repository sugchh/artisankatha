---
status: accepted
---

# A piece's facts live in a catalog module of the store's own, and its table grows with the lessons

Slice 27 in round 3. A piece's page will state facts that Medusa's product has no field for: how the piece comes to be in stock, how many days it takes to leave the studio, whether it can be paid in cash and returned, and later its craft, place, making method, materials, sizes, care and GST class. The old store keeps 22 of them in one table, `product_details`, in a module of its own.

## The module

- `apps/backend/src/modules/catalog` is a Medusa module named `catalog`, listed in `medusa-config.ts`: one data model, `ProductDetails` in the table `product_details`, and a service that is Medusa's generated reads and writes and nothing else. A save goes through a workflow (slice 30), and a read that joins Medusa's products goes through Query.
- A row is one piece's facts. It keeps the product's id, and a unique index on `product_id` where `deleted_at IS NULL` keeps one live row for each piece. The id lets a route find the row with one read. A row soft-deleted with its piece doesn't block a new one.
- `apps/backend/src/links/product-details.ts` links Medusa's product to the row, one to one, with `deleteCascade`. Medusa's workflow that deletes a piece, which Admin's delete runs, deletes its links, and `deleteCascade` deletes the row with them. Query reads a piece's facts as `product_details.*` on a product.
- Each column follows a field of the shared `ProductDetailsV1` in `packages/shared/src/catalogue/details.ts`, and a list column takes its values from the shared list, such as `STOCK_NATURES`. The model's defaults are the schema's (`ProductDetailsV1.parse({})`), so a row written without a value starts where the schema starts. A fact added to the model and not the schema, or to the schema and not the model, fails the typecheck: `COLUMNS_FOLLOW_THE_SCHEMA` beside the model compares their keys.
- Postgres refuses a value outside a list by the column's check. The schema turns cash on delivery and returns off for a piece made to order, and the table holds the same rule as a check of its own, `product_details_made_to_order_check`, since the cash check will trust the column. The old store held this rule in its schema alone. The schema also refuses what the table lets through, such as half a day, so the save workflow (slice 30) parses with the schema before it writes.
- `medusa db:generate catalog` writes the migration and its snapshot, and they are kept as Medusa writes them: `.prettierignore` leaves `apps/backend/src/modules/*/migrations/` alone, since each run rewrites the snapshot whole.

## The table grows with the lessons

The owner chose on 12 December 2026 that the table's columns come with the lessons that need them. Slice 27 adds five facts that need no list from a later slice: `stock_nature`, `dispatch_days_min`, `dispatch_days_max`, `cod_eligible` and `returnable`, with the old rule that a piece made to order is never paid in cash and never returned. Each later lesson that needs a fact adds, in its own pull request, the column and a migration from `medusa db:generate catalog`, the field in `ProductDetailsV1`, and the old cases that read it. The old `catalogue/details.test.ts` comes in whole: two of its seven cases run, and five wait for slice 32, whose publish gate reads every fact, so every column exists by then. Three of their lines read photograph notes that the schema doesn't have yet, so they sit under `@ts-expect-error slice 32`, and the typecheck passes until that slice adds them.

## What waited for slice 27

Round 2 wrote "slice 27" for the store's own catalogue as a whole. The storefront reads a piece's facts through the catalogue route, so its cases and notes that named slice 27 now name slice 28: a made-to-order bag line, cash on delivery for the whole bag, a line's craft and place, a piece's variants and made to order in its structured data. The craft page's count waits for the craft pages (slice 41). The backend's cash rule reads each piece's facts with the workflow that first saves them (slice 30), the order view's photograph words come with the photograph notes (slice 32), and the seed writes the facts in slice 34.

## Considered options

- The old store's whole table now, with the craft registry, the GST classes, the state codes and every vocabulary they need, in one migration. Fewer migrations, but lists that later slices own would come early. The owner chose against it.
- Facts in Medusa's `metadata` on the product. No migration, but no column types, no checks and nothing for Query to join.
- A foreign key from `product_details` to Medusa's product table. Medusa keeps each module's tables apart, and a link is its way to join them.
