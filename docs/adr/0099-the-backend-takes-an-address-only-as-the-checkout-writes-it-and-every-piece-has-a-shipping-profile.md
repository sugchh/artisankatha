---
status: accepted
---

# The backend takes an address only as the checkout writes it, and every piece has a shipping profile

Until lesson 94, Medusa took any text as a PIN code, a state, a phone or a name, such as a first name of 5,000 letters, and a NUL character in a request made it answer 500 (Issue 52, items 4 and 8). An address with an `id` on a cart's update overwrote the address of that id, on any cart: a request to one cart changed another shopper's delivery address. A piece made in Admin with no shipping profile went on a cart that needs no delivery, and its order had no parcel (Issue 54, item 2). The old store has no address rule at its backend, and hides a piece with no profile behind its publish gate. On 10 December 2026 the owner chose one middleware for the address rule and the default profile for a piece with none.

- `AddressBody` (`packages/shared/src/address.ts`) is the address as the checkout writes it: each field as the shared rule keeps it, the country `in`, and the landmark in `metadata` as `{ v: 1, landmark }`. A field that breaks the rule gets the sentence the checkout shows under it. A value the rule would still change, such as a name with a space around it or a number as typed, and any other field, such as `id` or `company`, get "Send the address as the checkout writes it." `AccountAddressBody` adds `is_default_shipping`. The storefront's `addressBody` answers the first type and its account write the second, so neither side can drift.
- `refuseOddCartAddresses` (`apps/backend/src/lib/addresses.ts`) reads `shipping_address` and `billing_address` on `POST /store/carts` and `POST /store/carts/:id`, and `refuseOddAccountAddresses` reads the body of `POST /store/customers/me/addresses` and `/:address_id`. Both answer 400 with the sentence of the first wrong field. Medusa runs its own body check first on these routes, so a request that Medusa refuses, such as an address by id on a new cart, gets Medusa's words.
- The shared rule refuses a control character inside every text field, such as a tab or a NUL, and half of an emoji's pair: "Take out the hidden character, such as a tab." A browser keeps a pasted tab in a text field, so a shopper can meet this sentence at the checkout.
- A field that holds only signs that print as nothing, such as a soft hyphen or a zero-width space, counts as an empty one (`isSeen`, 24 December 2026): it gets the empty field's sentence, and such a landmark is none. Inside a name they stay, since Bengali and Hindi join some letters with one.
- `refuseNul` (`apps/backend/src/lib/nul.ts`) answers 400 to a NUL in the URL or the body of any request under `/store` and `/auth`. Postgres keeps no NUL in text, so a NUL in a cart's metadata, a search, a cart's id in the path or Sign in's email made Medusa answer 500. A URL carries a NUL only as `%00`. This guard has no method, so it runs before the address rule: a NUL in an address gets its sentence, not the hidden character's.
- `every-piece-ships.ts` (`apps/backend/src/workflows/hooks/`) puts a piece that has no shipping profile on the store's default one, in the same workflow that makes or edits it, and takes the link back if that workflow fails. A piece made on a profile of its own keeps it. An edit that takes a piece's profile away gets the default back.
- The order's hook (`before-an-order.ts`) refuses a bag that holds a piece that needs no delivery: "This bag holds a piece that can't be delivered." This is the last line, for a piece taken off its profile some other way. It also refuses a bag whose delivery address isn't one the checkout writes: "This bag needs a complete delivery address." Medusa writes a new cart's address with its country alone and copies it to the order, so without it a request that skips the checkout could order a parcel with no name or street. The old store refuses such a bag when a payment starts. Medusa takes one handler for that hook, so each new rule is a named function that the handler calls in turn.

## Tests

- `address-rule.spec.ts`, the store's own: a cart's address with a wrong field gets that field's sentence; one as the checkout writes it is kept with its landmark, on the delivery and the bill; another address's id, a field the checkout never writes and an id alone on a new cart are refused, and the other cart's address stays as it was; the account's address follows the same rule; a bag with Medusa's own address of a country alone is never ordered; a NUL in a cart's metadata, a key, an address, a search, a cart's path and Sign in gets 400.
- `every-piece-ships.spec.ts`, the store's own: a piece made with no profile gets the default; a piece on a profile of its own keeps it; an edit that takes the profile away gets the default back; a bag with a piece that needs no delivery is never ordered.
- `address.test.ts` in the shared package: the hidden character in each text field, and the answers of `AddressBody` and `AccountAddressBody`.
- The backend's helpers write `checkoutAddress()` (`integration-tests/helpers/address.ts`). Their addresses had no street and no landmark metadata, which the checkout always sends.
- No old test file comes in: the old store's backend checks neither, and its publish gate's test of a missing profile belongs to that gate.

## Considered options

- One middleware in front of the address routes. Chosen by the owner.
- Validate hooks on `createCartWorkflow` and `updateCartWorkflow`. Rejected: they cover carts alone, and the account's address workflow has no hook before its write.
- For a piece with no profile, the default profile in the same write. Chosen by the owner.
- Hide such a piece from the shop, as the old store's publish gate does. Rejected for now: the Store API can't filter by profile, so it costs a catalogue change.
- Refuse it at Add to bag. Rejected: the shopper meets a piece they can't buy.

## Consequences

- An address update sends the whole address. Medusa takes part of one, and this store refuses it.
- The operator can't leave a piece without a shipping profile. A store with several profiles keeps the one the operator picks.
- Admin's routes still answer 500 to a NUL (Issue).
- Issue 52's items 4 and 8 are closed for addresses, and Issue 54's item 2 is closed. The account's own name and number still take any text (Issue).
