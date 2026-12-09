---
status: accepted
---

# Saved addresses are Medusa's customer addresses, and the checkout takes one by its id

Until lesson 91, every checkout asked for the whole address again, and the account kept none. The old store offers the account's saved addresses first, takes the chosen one by its id, keeps a new address while "Save to my addresses" is ticked, and fills the account's empty mobile number (its ADR-231). This store does the same, with one change the owner chose.

- A saved address is Medusa's customer address, read with the session's token from `/store/customers/me/addresses` and written with the SDK's `customer.createAddress`. The default is Medusa's `is_default_shipping`, and the account's first address is its default. No module or route of the store's own: Medusa's routes already answer for the token's customer only.
- One body for every address write, `addressBody` (`lib/addresses.ts`): the fields the shared rule parsed, India, and the landmark in `metadata: { v: 1, landmark }`. The cart's delivery and billing address and an account's address are written the same way. The `v` names the shape, so a later change can read an older one. A reader takes the landmark from any metadata that holds it as text, so carts written before this lesson still show theirs.
- A saved address posts its id and no fields. `chooseAddress` (`lib/checkout.ts`) finds it among the addresses read with the shopper's own token, and the shared rule parses it with the number typed. An id the account doesn't keep, such as one deleted in another tab or another customer's, says so under the button, and the page reads the account again. A saved address the rule refuses says to add it as a new address, since none of its lines is a field on the page. The old store also sent the shopper to the Addresses page; that page comes with slice 56 in round 3.
- What the page opens with (`checkoutChoice`): the address the bag holds, chosen among the saved ones when the account keeps it, or else in a new address's fields; with none, the default. A new address starts with the account's names, shown above it. The number is the bag's, or else the account's, or else the chosen address's.
- While a saved address is chosen, a new address's fields stay in the form, hidden and disabled: they post nothing. "The same place" compares every line but the phone, trimmed.
- "Save to my addresses" is ticked as a new address opens, as in the old store: it adds no charge, the shopper sees it and can untick it. The owner kept it ticked on 9 December 2026, when the security review asked whether a ticked box is the clear yes that India's DPDP Act asks of consent. The box is the island's state, so a refused press keeps it as the shopper left it. A ticked address joins the account before the order, since cash places the order in the same request; as the default when the account has none; and not when the account already keeps the same place.
- The account's empty mobile number is filled with the one typed only while the box is ticked. The old store filled it on every order; the owner chose on 9 December 2026 that one box keeps the address and its number. A write to the account that fails is reported, and the shopper pays on. The parcel carries the contact's number, also for a saved address that has its own (the old store's owner answer: the courier's call reaches whoever pays).
- The saved addresses are cards in the payment cards' frame (`ChoiceCard` in `components/ui/choice.tsx`), and the ways to pay now use the store's own `Radio` too. DESIGN.md gains a line for the saved-address card, which the owner said yes to on 9 December 2026.
- The old `lib/addresses.test.ts` comes whole but for its `deleteLabel` block, which waits for slice 56's Addresses page. The old `checkout-form.test.tsx`'s two signed-in cases run; its folds and its cases in a DOM wait for lesson 92. The old `checkoutAccount` cases come as the store's own `checkoutChoice` cases, since they build the old store's bag. The store's own browser case orders a diary twice: the second checkout chooses the address the first one saved, and asks for nothing again.

## Considered options

- Medusa's customer addresses, a saved address posted by its id. Chosen, as in the old store.
- The saved address's fields copied into hidden inputs in the browser. Rejected: the posted fields would need the rule's trust anyway, and the id is one value the account can check.
- The box unticked, or the account's number filled on every order. Rejected by the owner, as above.

## Consequences

- An account's addresses can't be changed or deleted until slice 56 brings the Addresses page, with Delete, before the store goes live.
- Medusa answers the first 50 of an account's addresses, and nothing caps how many a shopper saves (Issue).
- The checkout's island grew from 6.0 to 6.8 KB, and the page's scripts from 145.7 to 146.4 KB, of its speed row's 220 KB.
