---
status: accepted
---

# The store keeps listing values of its own, each with what it behaves as

Slice 93 in round 3, for Issue 255. A piece's stock nature, making method, materials and specs came from four fixed lists in code, so a palm leaf fan could only say "plant fibre", and every new value was a pull request. The old store has the same lists and no way to add to them. The owner chose on 14 December 2026 a list the store keeps and the operator edits in Admin, and on 15 December where its words show, where its page stands, what can change later, and what an own woven method may claim.

## What a value is

- A listing value is its words and what it behaves as. A stock nature behaves as one of the three the store has. A making method is woven by hand on a loom, made by hand another way, or not made by hand. A material names the claim words it stands behind, none by default. A spec has the unit its rows start with, and says whether it is a size.
- `packages/shared/src/catalogue/values.ts` is the one table of them, built-in and own. It replaces the list of hand methods in `claims.ts`, the size specs in the gate and the two label tables in the storefront. The publish gate, the claim words and the store's answer ask a value what it does, so each rule treats an own value as it treats a built-in one.
- The built-in values stay in code. Other rules name some of them: "hand painted" needs the method `hand_painted`, and "natural dye" needs the spec `dye`.

## How it is kept

- The catalog module gains the table `listing_value`, one row for each own value. A piece's saved facts name a value by its key: a built-in name, or the row's id, which starts with `lval_`. So new words change no piece, and no own value can collide with a built-in one added later.
- The columns `stock_nature` and `making_method` become text, with a check that each holds a built-in name or such an id. The facts' schema is made for the values the store has, `productDetailsFor(values)`, and refuses any other key.
- The table's check on a piece made to order covers the built-in nature only, since a check can't read another table. The schema turns cash and returns off for an own nature that behaves so, on every save, and the gate hides a piece where it didn't.
- A row the shared rules no longer take, as after a claim is dropped from the code, is left out and named in the log. It hides the pieces that have it and no others.
- A save of a piece's facts takes one lock with every change of the values. Before, each piece had a lock of its own. A test deletes a value and saves a piece that names it at the same moment; with a lock for each piece, both were accepted.

## What the operator can do

- Settings, Listing values, adds a value, changes its words, retires it, brings it back, and deletes one no piece has. Medusa puts a page of the store's own under Extensions in that menu. The facts form links to it in a tab of its own, and reads the values again when the operator comes back.
- A retired value leaves the form and stays on the pieces that have it. A value that a piece has, a draft among them, can't be deleted.
- Only the words change later, by the owner's choice. An edit of what a value behaves as could hide every piece that has it, or leave cash on for a piece made to order. A wrong value is deleted or retired, and added again.
- A value's own words keep the rule a description keeps, since a shopper reads them on every piece that has it. "Limited edition" is refused, and "eri silk" needs the claim "silk" ticked. Words that another value of the same fact has are refused too, whatever their case or full stops. A character nobody can see, such as a web page's soft hyphen, is taken out of the words, and the claim check reads every text without it.

## What a shopper reads

- The store's answer carries a piece's facts in words, with what its stock nature behaves as. The storefront spells no key any more.
- An own stock nature's words start the small text of the stock line, "3 left in this batch" and then "Seasonal batch.", or of a made-to-order piece's dispatch line. The line itself, its count and its rules don't change, and a sold piece shows none. DESIGN.md says so in its Buy row line, by the owner's yes of 15 December 2026.
- A method woven by hand on a loom supports "handwoven" and "handloom" once the piece's loom is recorded, by the owner's choice, as the store's own Handwoven does.

## Old cases changed

- `lib/product.test.ts`, the piece page's test and the catalogue routes' tests pin a fact's key in the answer. They now pin its words; what each expects on the page is unchanged. The case that a method "other" shows no row moved to the backend's shape test, where the answer drops it.
- The publish gate's and the shaper's tests pass the built-in values in the gate's context, and the claim words' tests look the facts' values up first.
- `tests/e2e/admin/listing-details.spec.ts` shares its helpers with the new journey from `admin/listing-details.ts`. One worker runs Admin's journeys, since two at once would take the same next SKU.

## Considered options

- Values added in the repo, each a pull request: typed whole, and the operator waits for a deploy.
- "Other" with free text on a piece: nothing groups such text, and the gate can't judge a claim against it.
- A second column beside each fact for the own value, with the built-in column holding what it behaves as. The database could then check a made-to-order piece whole, but each fact would live in two places, and the materials and specs are lists in one column already.
- A key made from the words, such as `seasonal_batch`: it reads better in the database, and goes wrong at the first change of words.

## Consequences

- A rule that compares a saved stock nature with a name misses the store's own values. Code reads a saved fact through `resolveFacts`, and the types of the shaped answer hold only what a value behaves as.
- The filters have no material or method yet. When they do, whether an own value joins them is a question of its own.
- Who may edit the list follows Admin's roles (slice 76). Until then every Admin user may.
- The lock is in the backend's memory, so it holds for one process. Two backends at once, as in a round 4 deploy, need Medusa's Redis lock.
- The store's answer changed its shape, so the backend and the storefront go out together.
