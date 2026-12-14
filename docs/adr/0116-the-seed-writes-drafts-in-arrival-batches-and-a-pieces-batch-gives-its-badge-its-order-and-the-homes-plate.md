---
status: accepted
---

# The seed writes drafts in arrival batches, and a piece's batch gives its badge, its order and the home's plate

Slice 34 in round 3. Until now `seed-demo.ts` published the old store's 73 pieces as it made them, in no batch, and a card showed a photograph, a name and a price. The old store seeds its pieces as drafts, in four arrival batches, with a second script that publishes them for a preview; it orders the newest by the day a batch arrived, gives each card one badge, and heads the home with the newest batch. This store brings all of it, as far as the facts it holds today allow.

## The seed

- `scripts/seed.ts` reads `seed/catalogue.json` through one schema (`seed/catalogue.ts`), checks every photograph in `seed/photos/` by its name, length, hash, WebP signature and header size (`seed/photos.ts`), and runs every title, description and alt sentence through `lintClaims`, all before its first write. A bad edit is refused with `seed_catalogue_invalid` or `seed_photo_mismatch`, naming each problem.
- Each new piece is made as a draft by one workflow (`workflows/seed/import-seed-piece.ts`): its photographs uploaded through whichever file provider is set, the product in its category, item type and batch, its stock at the studio, and its facts with its SKUs through the facts workflow, the path Admin's form takes. A failure anywhere undoes the piece whole.
- `scripts/seed-preview.ts` publishes every draft whose handle is in `catalogue.json`, through Medusa's own product update, the path Admin's Publish button takes, and changes nothing else. It prints what the store shows and what the gate hides, with each blocker.
- The old store seeds drafts so that the operator confirms each demo fact before a piece shows. A saved fact is now the owner's word (ADR 0112), so nothing waits for a confirmation; the two scripts stay, as the map planned, so a fresh database starts as a production store would, with nothing shown until someone publishes it.
- Neither script takes an argument, and neither runs outside development and test. `config/env.ts` refuses them with `seed_refused_production` as it loads, before it checks a setting (`seedRefusal`), finding the script past Medusa's own options as the CLI does, and named by `--file` too. Each script then checks APP_ENV again as it starts (`refuseOutsideDevelopment`), from the environment alone, so no way of writing the command line runs it in production. `scriptArguments` reads the words after `--`, which setup-store's `--check` uses too.
- The browser tests' backend runs setup-store, the seed and the preview, and reads the storefront's publishable key from Postgres: the key is public, and the seed no longer writes it to a file.

## A piece already in the store

The old seed keeps a piece whose handle exists exactly as it is. This store's seed, since lesson 106, fills in what such a piece lacks: its HS code, its parcel, its stock managed and kept at the studio, and its facts. On 14 December 2026 the owner chose that it also puts a piece in its record's batch when the piece is in no collection, so the development store, seeded before batches, gets its badges and its plate. By the same rule it gives a piece with no item type or no category its record's, which the gate needs. A piece the operator put in a collection, typed or filed keeps what it has, and a second run changes nothing. On a copy of the owner's development database the seed filled 66 pieces (65 batches, 4 item types, 3 categories), made none, uploaded no photograph, and all 73 seeded pieces then passed the gate; a second run filled nothing.

## Arrival batches

- An arrival batch is a Medusa collection whose metadata holds the day its pieces arrived and, if the operator wrote one, a note: `ArrivalBatchV1`, `{ "v": 1, "arrived_on": "2026-12-11" }`. The seed makes four, Kantha, Sabai, Dokra and Pattachitra, dated 3, 12, 26 and 50 days before the run that first makes them; a later run keeps their days.
- The catalogue's load reads each piece's collection (`batchOf` in `modules/catalog/shape.ts`). A collection without a well-formed day is no batch, and the gate warns of it in Admin: "No arrival batch", or that its day is malformed. A batch is never a blocker.
- `GET /store/catalog?batch=` lists one batch's pieces, and every answer lists the stall's batches, the newest first, each with its count of shown pieces, a sold one included. A piece's page carries its batch.
- Newest first means the day a piece's batch arrived, then the moment it was entered, then its handle: a batch's pieces stay together, and a piece in no batch comes after every batch. "Similar pieces" orders each group the same way.

## What a shopper sees

- A card carries one badge (`badgeFor` in the shared `catalogue/badges.ts`), in DESIGN.md's order and looks: Sold out, Temporarily reserved, One of a kind, Assorted design, Made to order, then "Arrived 11 Dec" while the batch is under 21 days old (`BUSINESS.merchandising.new_badge_days`). The page judges it on the day it is drawn in IST, after its cached answer, so a badge leaves a card on its day whatever the cache holds.
- The badge sits in the card's first line under the photograph. The craft and district join that line with slice 41; until then a card with no badge has no first line. Under "Just in at the stall" a card leaves out the arrival badge, since the section names its pieces as just in.
- A small batch with five or fewer left says "3 left" beside its price, with the rani dot; the number five is now the business record's, and the stock line reads it too.
- The plate shows the newest batch: the chalk aside "Ek dum fresh!", "Kantha, unpacked on 11 December" (a batch's title names its craft), the operator's note or the count of its pieces that can be bought, "See the new batch" to `/shop?batch=…`, and three photographs. Its lead is the home's LCP image, fetched first at high priority. Just in shows the newest pieces the plate doesn't, and lets its photographs wait. With no batch, or a batch whose pieces have all sold, the plate keeps the store's own words.
- The old plate picks one photograph for each item type in the batch, from the facets' photographs, and adds the craft's own link with its count; both read the craft facet, which comes with slice 41. Until then the plate shows the batch's three newest pieces, or its newest alone when it has fewer than three, at 3:4 in the lead's own track.
- A card's first line is a row of the grid of its own, so the names of a row start on one line whether or not a card has a badge. A listing of one batch leaves the arrival badge off its cards: the chip already says it.
- The shop and a category list one batch at `?batch=`, named on a chip, "Arrived 11 Dec", that leads back without it. The batch is a field of the listing's form, so a sort, a tick, a page and the filter sheet's count keep it, and "Clear all filters" clears it. A batch the stall doesn't list gets no chip and no field, as a value with no box gets none (ADR 0063).

## Tests

- Brought whole or nearly: the old `badges.test.ts`, the date and metadata cases for the batch, `seed/catalogue.unit.spec.ts`, `seed/photos.unit.spec.ts` and `http/seed.spec.ts`. Their cases about demo sources, the operator's checklist and the confirmed craft are deleted, not skipped (ADR 0112).
- The waiting `slice 34` cases run: seven of the env module's, five of the resolver's, two of the gate's, and the home's five plate cases at their widths. Three browser cases also read a card's craft and district, so they wait for slice 41, and a case of the store's own beside each checks the badge, the count and the batch's pill without it.
- What later slices bring waits for them: the Blog's demo posts (72), the demo reviews (73, 75), the national holidays (40), and the golden fixtures and the cases that read a piece's place (41).

## Consequences

- A batch's day is counted from the run that made it, so a development store's badges leave its cards 21 days after its first seed with batches: Kantha's on 1 January 2027 for a store seeded on 14 December 2026. The operator dates a new batch in Admin, in its collection's metadata.
- Nothing keeps two seeds apart. The old seed took a lock from Medusa's locking module, but that module keeps its locks in one process's memory by default, and two `medusa exec` runs are two processes. Run the seed once at a time.
- `.env.example` is now read by the env module itself, with Node's `parseEnv`, where `process.loadEnvFile` read it before: a test that loads the module afresh sees the values. A value already set still wins.
- The intake skill (`.claude/skills/artisan-product-intake`) and `docs/catalogue-content-policy.md` come with the seed, with no Source column and no owner's answers: a draft's values are the owner's word too.
