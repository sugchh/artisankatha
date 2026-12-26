---
status: accepted
---

# A cash order is placed in one request, with the store's own provider

Until lesson 95, the storefront's server placed a cash order with Medusa's own calls in a row: the delivery, a payment collection, a session with Medusa's system provider, then the completion (Issue 56, item 1). Anyone with a cart's id and the publishable key could make the same calls with no account. A delivery fee that the operator changed between the page and the press changed what the shopper owed, and nobody told them (item 5). Nothing limited the presses (item 4). On 10 December 2026 the owner chose the store's own cash provider, and a refusal when the total moved.

- `POST /store/carts/:id/payment-attempts` places a cash order in one request. Its body is `PaymentAttemptBody` (`packages/shared/src/contracts/payment-attempt.ts`): `provider` is `"cod"`, and `total_paise` is the total the checkout page showed, in whole paise. Nothing else is taken. It answers `{ order: { id } }`. The address is the old store's: the rate rows already name it, and the payment hold and Razorpay join the same route in slice 58.
- Its middlewares run in this order: `refuseOthersCarts`, which answers 404 for a cart that another account holds (ADR 0098); `refuseGuestCarts`, which answers 403 `sign_in_required` for a cart with no account behind it, since the store's checkout needs one; 300 presses for each address (ADR 0210) and 10 for each cart in 10 minutes, then 429 `rate_limited` with `Retry-After`; then the body.
- `place-cod-order.ts` (`apps/backend/src/workflows/checkout/`) takes the cart's lock. Medusa's own completion takes that lock on its own route, and leaves it to the workflow that runs it as a step. A cart that is an order already answers that order, so a second press, in the same tab or another, and a press after a lost answer get the one order. Otherwise the workflow refuses a total that moved, with 409 `total_changed`, and a bag that the cash rule refuses, with 422 and the reason's code. Then it opens a payment collection if the cart has none, a session with the cash provider, and Medusa's completion, which runs the order hook and authorises the session. A step that fails undoes the steps before it.
- The storefront writes the bag's address and its delivery before it asks for the order, and Medusa changes no bag that is an order. So a press that Medusa refuses for that, or that finds the bag ordered already, sends its start once more and opens the order (`openOrderMade` in `actions/checkout.ts`). While another press has the bag, it goes on trying for about the 15 seconds that the start itself waits.
- The cash rule is `codBagOffer` in the shared package, the old store's rule over the business record's `cod` part: whether the store offers cash at all, and its ceiling of ₹5,000. Each reason is a refusal code of its own: `cod_disabled`, `piece_not_eligible` and `order_over_limit`, each with the old store's sentence. The old store answers `cod_not_available` with the reason in `details`, which Medusa's JS SDK drops on its way to the page (the old store's Issue 368). Every piece allows cash until a piece's facts say otherwise (slice 27).
- Cash is the store's own payment provider, `pp_cod_cod` (`apps/backend/src/modules/cod`), the old store's file. It moves no money and authorises at once. Admin names it "Cod (COD)", where it named Medusa's provider "System (DEFAULT)" with a warning about refunds. A refund of a cash payment in Admin needs the UPI transfer's reference, the UTR, as its note, and the payment keeps the UTR alone. `setup-store` gives the region India the store's two providers and no other, so Medusa's system provider comes off and refuses a session. This supersedes ADR 0008.
- The order hook (`before-an-order.ts`) refuses a cash session for a cart with no account behind it, then runs the cash rule again, since Medusa's own routes still take a cash session and a completion.
- The checkout page posts the total it shows in a hidden field, `total`. The Server Function adds the delivery, then calls the route with the shopper's token and address. A total that moved answers "Your total is now ₹949. Check it, then press Place order again.", and the page reads the bag again. An ended session goes to Sign in. Too many presses answer "That's a lot of tries. Wait up to 10 minutes, then try again." Any other coded refusal answers in its own shared words, and Medusa's own words answer "We couldn't place your order, and you owe nothing."

## Tests

- `cod.test.ts` in the shared package: the old file whole, five cases of `codBagOffer`, and one case of the store's own for `cashAllowed`, which the checkout's ways to pay read.
- `errors.test.ts` and `payment-attempt.test.ts` in the shared package, the store's own: each reason's code, status and sentence; the body takes cash and whole paise alone.
- `modules/cod/__tests__/service.unit.spec.ts`: the old file whole, eight cases.
- `rate-limit.unit.spec.ts`: one case of the store's own for the count by cart.
- `cash-order.spec.ts`, the store's own, after the old `checkout.spec.ts`'s cash cases: one request, the store's provider, authorised and not captured; two presses at once and one later give one order; a moved total; above ₹5,000; a bag with no account; another account's cart; the eleventh press; another way to pay or a total that isn't whole paise; the region without Medusa's system provider; a refund by its UTR alone.
- `order.spec.ts`: its cash cases pay from an account's cart, the limit's refusal has the shared code, and a guest's cash order through Medusa's own routes is refused.
- `checkout.test.ts` in the storefront: the total the form sent, and the sentence of a moved total.
- The old `checkout.spec.ts` waits for slice 58, since every case reads the payment hold's record. The old `checkout/cod.unit.spec.ts` waits for slice 40, since every case reads the courier's answer for the PIN code. `account-checkout.spec.ts`'s waiting case moves from slice 59 to slice 58: it starts a Razorpay attempt, and it asks `sign_in_required` of a cart with a guest's email, which lesson 93's guard answers 404.

## Considered options

- The store's own cash provider. Chosen by the owner.
- Keep Medusa's system provider (ADR 0008). Rejected: the old provider's test waits, and a session with it skips the store's rules for cash unless the hook names every provider.
- Refuse a moved total and show the new one. Chosen by the owner.
- Order at the new total, as before. Rejected: the shopper owes what they never saw.
- The reason in `details`, as the old store sends it. Rejected: the SDK drops it, which is the old store's Issue 368.
- A route of its own name, such as `/cash-order`. Rejected: the old address is the one the rate rows and slice 58 use.
- The lock in the route, through Medusa's locking module. The first draft did this, and the code review moved it into the workflow, where Medusa's documentation for its completion puts it.

## Consequences

- A store set up before this change offers no cash until `setup-store` runs once, since its region doesn't offer `pp_cod_cod` yet. An order placed before it keeps Medusa's provider, and its page shows no way to pay.
- The lock is Medusa's own, which keeps its locks in memory. Two backend processes would each take their own: Redis locking comes before a second process (round 4, Issue).
- A signed-in account can still order cash through Medusa's own routes, without the total check or the count of presses. Slice 58 refuses Medusa's own completion without a payment attempt (Issue).
- Issue 56's items 1, 4 and 5 are closed for cash, and item 2 for a second press. The courier's answer for the PIN code and the call before the parcel leaves stay open.
