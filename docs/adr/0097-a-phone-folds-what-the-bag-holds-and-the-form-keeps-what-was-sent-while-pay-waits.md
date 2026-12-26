---
status: accepted
---

# A phone folds what the bag holds, and the form keeps what was sent while Pay waits

Until lesson 92, a phone showed every field of the checkout open, also when the bag already held the shopper's details, and the fields could change while a press of Pay was on its way. The old store folds a section the bag holds into a card with Change (its ADR-172 and ADR-337), and holds the fields read-only while Pay waits. This store does the same, with the store's own names and without the PIN code's answer, which slice 40 brings in round 3.

- What the bag holds is the cart's address, read for its own customer (`savedAddress`), back through the shared rule (`finishedSections` in `lib/checkout.ts`). Contact says the account's email and the number, and Deliver to says the parcel label's lines without the number, in one line as in the old store. Only a press of Pay writes the cart's address, after the same rule accepts it, so a card never says what the store refused. `TypedAddress`, the rule without the email, moves from the Server Function to `lib/checkout.ts`, so both read it.
- The checkout reads the cart's address whole (`*shipping_address`). Medusa leaves out an address's `metadata` when it is named alone, so since lesson 90 a cart's landmark never came back to the page: the browser check found it on the folded card.
- Below 768 px a section folds at two moments only: as the page opens, and on an accepted press of Pay. Something to fix opens it: an error in its fields, or a refusal of the saved address chosen. Change opens it and puts the focus on its chosen address or in its first field. One `FoldingSection` (`components/commerce/folding-section.tsx`) draws the card, hides the section's own content below 768 px, and moves the focus; each section names its fields and the refusals that open it in one table. A section the shopper opened, or pressed Pay with open, stays open until the next accepted press, so a card never takes a field from under the shopper. A shopper who looks at another page and comes back finds it open too (ADR 0095). The island keeps the open sections with the answer of Pay they followed, from events only: Change and a press add to them, an accepted answer clears them, and a refused one keeps them. From 768 px every section shows whole. A folded section's fields stay in the form, hidden on a phone, so Pay sends them.
- The old store also keeps the address open until its PIN code has an answer. The PIN's lookup comes with slice 40, and the rule with it.
- An accepted press now answers the fields it sent, as a refusal does: React resets a form once its action answers, and until now an accepted press put back the fields the page opened with. Once the cart's address is written, the Server Function calls `refresh()`, so the page reads the cart again and the cards say what the store accepted. An accepted online press folds nothing until Razorpay's window is open, so the page moves while the window covers it. Until ADR 0204 it also opened, for that moment, the sections that the press had found folded.
- While Pay waits, and while the store confirms a payment, every field is read-only: still sent, still focusable, on khadi inside a sutli edge that hover no longer darkens, as DESIGN.md's Inputs say. A select has no read-only of its own, so the state goes back to the one sent, and says `aria-readonly`. The Save box and the saved addresses' group say `aria-readonly`, and keep the choice that was sent. The form doesn't say `aria-busy`: it holds the status line, and a screen reader could hold back "Opening the payment window." until the wait ends. The ways to pay are the page's own radios (ADR 0095), so the island can't hold them: slice 40 brings them into the island, with cash on delivery's PIN rule (Issue).
- The storefront's tests that need a browser's DOM run in happy-dom 21.0.4, a devDependency, as in the old store. The owner chose it on 9 December 2026 over jsdom and Vitest's browser mode.
- The old `checkout-form-folds.test.tsx` comes with two of its three cases waiting for slice 40, since they read a PIN's answer. Its press of Pay finds the button by its type: this store's button holds both labels, and the chosen way to pay shows one (ADR 0095), so its text is never "Pay ₹1,349" alone. The old `checkout-form.test.tsx` runs in happy-dom again, with its folds and its read-only case. Its case "opens a finished section that has an error…" waits for slice 40, since it also reads an unserved PIN, and a case of the store's own checks the rest of it. Its case "keeps the address, the Save box and cash on delivery as chosen…" waits for slice 40 too, since it reads the old names of the ways to pay.

## Considered options

- Fold on a page open and an accepted press, from events (the old store's ADR-337). Chosen.
- Fold whenever the bag holds a section and nothing in it is marked. Rejected: the old store had this, and its audit found a refused address folding under the shopper's typing.
- Disabled fields while Pay waits. Rejected: a disabled field leaves the focus order, and a screen reader calls it dimmed.

## Consequences

- A press that wrote the cart reads the checkout's Medusa reads again, also when it is refused after the write.
- The ways to pay can still be changed while Pay waits; the press sends the one chosen as it was pressed (Issue).
- The checkout's island grew from 6.8 to 7.6 KB, and the page's scripts from 146.4 to 147.2 KB, of its speed row's 220 KB.
- At 200 % text on a phone, Change goes under the card's words, at the right, so the words keep their room beside the disc.
