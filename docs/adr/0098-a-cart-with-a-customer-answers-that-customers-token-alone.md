---
status: accepted
---

# A cart with a customer answers that customer's token alone

Until lesson 93, Medusa answered a cart to anyone who sent its id with the publishable key: the read gave the customer's email and delivery address, and the same id changed the address, added pieces, moved the cart to another customer and placed its order (Issue 52, items 1 to 3). The old store keeps Medusa's rule, with the cart's id in an httpOnly cookie, and checks the cart only when a payment starts (slice 59). On 10 December 2026 the owner chose that a cart with a customer answers that customer alone.

- `refuseOthersCarts` (`apps/backend/src/lib/carts.ts`) runs on every route under `/store/carts/:id`, and on `POST /store/payment-collections`, which names its cart in the body. The first matcher has no method, so Medusa registers it with `app.use`, and it covers the read, the update, the lines, the delivery, the transfer and the order. Medusa checks a customer's token on every store route before it, and leaves the customer it verified on the request. The middleware reads the cart's `customer_id`, and answers 404 in Medusa's own words for a missing cart, `Cart with id '…' not found`, unless the token names that customer. A stranger can't tell a cart that is someone's from a cart that doesn't exist. The order that a cart became is asked for under the same path, so it keeps to the same rule (ADR 0203).
- A cart with no customer stays open to its id: a bag before Sign in. A cart that Medusa ties to a guest record, as it does for a cart made with an email, answers nobody. This store's checkout never sends a cart an email, and a guest has no token.
- The storefront sends the session's token with every cart call: the bag's read, Add to bag, a line's change, and the checkout's update, delivery, payment and order (`sessionHeaders` in `lib/data/session.ts`). Medusa ties a cart made with a token to its customer, so a signed-in shopper's new bag is theirs from its first piece.
- Sign in reads the bag with the token that just came back. Another customer's cart reads as none, keeps its owner and its address, and this browser forgets it. A bag that is an order of the shopper who signs in is kept, since the empty bag names that order (ADR 0203). The storefront's own owner check from ADR 0092 (`isAnothersCart`) is gone: the backend holds the rule now.
- When a session ends on its own, after 30 days or when Medusa refuses the token, the bag reads as empty until the same account signs in again. Sign out already forgot the bag.

## Tests

- `whose-cart.spec.ts`, the store's own: a cart with no customer answers its id; a customer's cart answers that customer, and 404 to another customer and to a stranger, as for a cart that doesn't exist; nobody else changes, moves, pays for or orders it; its customer pays in cash and orders it.
- The old `account-checkout.spec.ts`: its first case runs. Its setup lines that pin later slices come out: the hold reconciler (slice 59), Cloudflare's siteverify (Turnstile) and the courier's cache (Shiprocket). `runSetupStore(container, …)` is `setupStore(container)` here. `orderPlacer` and `accountHolder` take the publishable key's header in place of the container, and the order is placed in cash through Medusa's own routes until slice 59 places it in one request. Its second case waits for slice 59.
- `order.spec.ts`'s case "is read by its customer, and by nobody else" pays and orders with its customer's token.
- The old bag tests now expect each cart call's header: `undefined` when nobody is signed in, the token otherwise. The old store sent no token, so those expectations pinned its implementation. Their stubs of `@/lib/data/session` name `sessionHeaders`.

## Considered options

- Its account only: every cart route asks for the token of a cart's customer. Chosen by the owner.
- Anyone with the id, as in the old store, with the backend refusing only to move a cart that has another customer. Rejected: the read still gives anyone with the id the customer's email and address.
- The storefront's check alone (ADR 0092). Rejected: once round 4 puts the backend on the internet, a request can skip the storefront.

## Consequences

- Each cart call costs the backend one more read, of the cart's customer.
- Routes that take a cart's id in a query, `/store/shipping-options?cart_id=` and its price, and the payment sessions under a collection, stay as Medusa has them (Issue).
- Issue 52's items 1, 2 and 3 are closed. In item 7, a second save that crosses the first now fails before it can read the first one's address. Items 4 and 8, what an address may hold, are lesson 94's; items 5 and 6 wait.
