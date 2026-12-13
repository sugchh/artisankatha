---
status: accepted
---

# The publish gate shows a piece only when its page's facts are filled in, and a piece's page comes from the catalogue

Slice 32 in round 3. Lessons 102 to 105 gave a piece's facts a table, a save and a form, with five facts. The old store shows a piece only when the publish gate lets it: one pure function over the product and its facts, run on every catalogue read, that names each thing still missing. This store brings that gate, the facts its rules and the piece's page read, the next free SKU, and the catalogue's product route that a piece's page reads. A saved fact is the owner's word (ADR 0112), so the gate reads values alone.

## The facts

- `product_details` gains ten columns in one migration: the craft, what's included, whether the design is assorted and its note, the making method and the loom, the materials, the specs, the care text, and a note for each photograph (its alt text, what it shows, whether it is the piece itself, who took it, its licence, its credit and whether the credit must show). A row saved before the migration reads each column's default.
- The craft comes forward from slice 41, by the owner's choice on 13 December 2026: a piece's SKU starts with its craft's code. `vocab/crafts.ts` holds the five crafts with their names and SKU codes, and no zod. A craft's places, other spellings and page stay with slice 41, and so does the place a piece comes from. The GST rate class comes with slice 35, the arrival batch with slice 34.
- The craft column is text: the shared schema holds the list, so a new craft needs no migration. The making method has no "unconfirmed": a blank method is no method stated. Only a handwoven piece keeps a loom: the schema clears it for any other, as it turns cash and returns off for a piece made to order.
- Every word the operator types has a cap in the shared schema, `FACT_CAPS` (an item 120 characters, the care text 1,000, 20 rows, 30 photograph notes), since the facts route takes them from Admin, and Admin's form stops at the same numbers.

## The gate

- `assertPublishable` in `catalogue/publishable.ts`, in groups of rules (the facts, the claim words, Medusa's record, the stock), returns the verdict, the panel's heading, the blockers and the warnings. The catalogue shows a published piece with no blocker. Nothing refuses Admin's write: a piece that fails reads "Published but hidden from the store".
- The blockers are the old store's that read a value this store holds: the facts and their rules, the claim words in the title, subtitle, description and every alt text, the item type with its SKU code, an active category, a photograph, a handle the store's addresses take, each variant's SKU, whole-rupee price, weight and dimensions, the HS code, the storefront's sales channel, a shipping profile, and stock at the warehouse with backorders off. A category counts only when a shopper can browse it: active and not internal. The warehouse is the store's first stock location; `lib/warehouse.ts` finds it, for the gate, setup-store and the seed alike.
- The blockers and warnings that read a source, a confirmation, a confidence or a demo mark are gone (ADR 0112). The place's and the GST class's come with their slices.
- `catalogue/claims.ts` names each claim word no fact supports. A filled-in fact supports its word: "handmade" needs a hand making method, "silk" a silk material.
- A piece's SKU is `<CRAFT>-<TYPE>-<NNN>`. Admin's facts route suggests the next free one for each variant that needs one, one past the highest live SKU with the piece's prefix, and the form puts it in the field. "That SKU is already in use" now offers the suggestion.

## The catalogue

- The load runs the gate between a product row and the piece a listing shows. A shown piece now carries its page's parts too: its photographs with their notes in the gallery's order, its variants with their options, prices and stock, its facts and its craft. The backend's copy in Redis holds them (about 210 KB for the 73 seeded pieces), checked on read against the shared `CatalogCopy` schema, so a copy an older backend wrote is loaded afresh.
- `GET /store/catalog/products/:handle` answers a piece's page and its similar pieces from that one copy: the piece's categories first, then its craft, newest first, four at most. Similar pieces by craft come now with the craft. An unpublished, hidden, unknown or malformed handle answers 404 alike.
- `GET` and `POST /admin/products/:id/details` answer the piece's photographs, its readiness and its suggested SKUs with its facts.
- The cash rule refuses a piece with no facts, as the old store's does: the gate keeps such a piece out of the shop.
- The seed gives each item type its SKU code and each piece its HS code, parcel, facts and SKUs, through the facts workflow, the path Admin takes, and ranks each variant in its record's order. It checks every record before it writes anything, and fills in what an existing piece lacks, its stock too: a piece seeded before 6 December 2026 has no stock management and no stock at the studio, and the gate hides it for both, so the seed turns its stock management on, puts the record's stock at the studio, and forgets the shop's copy at its end. A database seeded before this lesson shows its pieces after one more run, and a piece the operator gave facts keeps them. The owner's own database showed the gap: 72 of its 74 pieces stayed hidden after the first run (13 December), and a copy of it showed 68 after the fixed one; the other six lack an item type or a category, or were made in Admin.

## The old tests

A case that reads a source, a confirmation, a confidence or a demo mark is deleted (ADR 0112). A case that also needs a later slice waits for it.

- Shared: `claims.test.ts` and `sku.test.ts` come whole, the claims' reasons without "confirmed", and three phrases that failed only because a photograph stood behind their fact are gone. `publishable.test.ts` loses its sources, demo and `isSourced` cases; its complete piece waits for slice 34's arrival batch and its origin case for slice 41, and cases of the store's own cover the rest of each now. `details.test.ts` runs its photograph-note cases; its two cases that read the place wait for slice 41. `metadata.test.ts` brings the item type's SKU code; its plural waits for slice 42.
- Backend: `catalog-gate.spec.ts` and `sku.spec.ts` come in. In `catalog.spec.ts` the photograph-sourced piece becomes a piece with no material, hidden by a value, so the old lists of handles hold; the availability cases wait for slice 58, whose payment holds that route subtracts; the cases that read a batch wait for slice 34. The resolver's old case of pieces asked for by handle is deleted: nothing in the old store asks for them. The waiting readiness cases of `product-details.spec.ts`, the facts save of `storefront-revalidate.spec.ts`, and the unit cases of variant order and similar pieces run.
- Admin: the waiting cases of `listing-form.unit.spec.ts` for the suggested SKU and a photograph's attribution run; its cleared-field case waits for slice 41. `lists.unit.spec.ts` comes whole, with test words that are no longer fact sources.
- Storefront: the old `product-page.test.tsx` comes as the piece page's own test, its craft cases waiting for slice 41, its delivery check for slice 40, its reviews for slice 75. `gallery-viewer.test.tsx` comes whole. The waiting made-to-order, cash-for-the-bag and structured-data cases run; the bag's cash case expects DESIGN.md's information notice.
- Browser: the 15 waiting cases of `browse/product.spec.ts`, `bag.spec.ts` and `browse/revalidate.spec.ts` run, on the earlier ADRs where they pin an old shape: the bar's button sits inside its form (ADR 0080), a caption ends before the photograph's place (ADR 0068), the lightbox's photograph is measured inside its padding (ADR 0071), the enlarged-text bar case runs at 150 % (ADR 0080), and a price line waits for "incl. GST" until slice 35. Three of `bag.spec.ts`'s cases wait: one for the craft line and the pinned header row (slice 41), two for the bag summary's hold note and ticks (slice 58). The store's own stand-ins that the old cases now cover are deleted.

## What a shopper sees

- A piece's page lists its facts, What's included and Care, says a made-to-order piece's lead time and terms, captions each photograph by what it shows, and names the photograph's credit when its licence asks.
- A piece of several variants shows its options as pills that link to `?variant=`, so the page draws the chosen variant with no script; a sold-out value stays, marked "(sold out)". The phone's buy bar names the chosen option over its button.
- View larger is its words in neem with a Maximize icon before them, by the owner's choice on 13 December 2026, from a Claude Design canvas: at the caption's right, or on its own line under a caption too long to share the row.
- The bag line and its drawer name the chosen option. A made-to-order piece goes in once: its row turns to View bag, and a second press answers "This piece is made to order, so your bag takes one of it."
- The bag says, in an information notice, that cash on delivery isn't offered when a piece in it takes none, and names that piece.

## Considered options

- Every fact the page reads in this lesson, chosen by the owner, against the gate on the five facts with the rest in lesson 108.
- The craft's key and SKU code now, chosen by the owner, against the SKU's shape alone until slice 41.
- A piece's page read fresh from Postgres at each storefront miss, against the copy: the copy already holds every shown piece, so one read answers the piece and its similar pieces, and a hidden piece is missing from it by construction.
- The old store's availability route: it subtracts other shoppers' payment holds, which come with slice 58, so its cases wait for that slice. The storefront reads a variant's live stock from Medusa's Store API until then (ADR 0076).

## Consequences

- A product made by a script without facts, SKUs or a parcel no longer shows. The seed fills them in.
- `next.config.ts` sets `agentRules: false` and `experimental.agentUpgrade: false`. Next.js 16.5's `next dev` writes an `AGENTS.md` of notes for coding agents, which a commit of every change would take in, and its upgrade reminders stop an agent's `next dev` or `next build`. The repo keeps its own guidance, and upgrades come from Dependabot; with both off, `next dev` removes the file it wrote before.
- The Redis copy grows from about 30 KB to about 210 KB for 73 pieces.
- STORE_FIELDS and its contract test move to lesson 120, which reads the account and its orders through Medusa's own routes.
- A piece the gate hides can still be put in a cart through Medusa's own Store API, as in the old store: the Issue holds it, with the gate's check at an order's completion as the fix.
