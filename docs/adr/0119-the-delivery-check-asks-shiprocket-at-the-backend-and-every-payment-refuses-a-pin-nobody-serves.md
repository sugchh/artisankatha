---
status: accepted
---

# The delivery check asks Shiprocket at the backend, and every payment refuses a PIN nobody serves

Slice 40 in round 3. A shopper types a PIN code on a piece's page or at the checkout, and the store answers whether a courier delivers there, whether cash on delivery is offered, and between which days the parcel should arrive. The old store asked Shiprocket for this at its backend, and its checkout read the answer before it took any payment. This store brings that, shaped by the owner's answers of 15 December 2026: the Shiprocket fulfilment provider waits for Create shipment, and the owner's own Shiprocket API user answers `npm run dev`.

## The backend

- `apps/backend/src/modules/shiprocket/client.ts` asks Shiprocket two things: the postcode directory (a PIN's state and district) and courier serviceability (which couriers carry a 0.5 kg parcel from the warehouse's PIN to the shopper's, whether any takes cash, and in how many days). It signs in with the API user and keeps the token in Redis for nine days; Shiprocket's token lasts ten. A known PIN's place is kept 30 days, an unknown PIN's for a day, and a courier answer six hours, so random PINs don't keep reaching Shiprocket. Each call waits five seconds, is tried once more after a timeout or a 5xx, signs in again after a 401, and never follows a redirect, so the sign-in's password goes to no other host. Calls at the same time share one sign-in, and a refused sign-in is left alone for 15 minutes, or until a restart: Shiprocket blocks an API user after too many failed ones, and on 15 December 2026 it blocked the owner's, when the settings loader had cut a password with a `#` and a `$` in it and each PIN check signed in twice. Its log lines are fixed labels: never a PIN, an address, a token or the password.
- The old client's shipment calls, pickup locations and tracking come with Create shipment (slice 65) and the courier's updates (slice 66). Their old test cases wait for those slices.
- `GET /store/pincodes/:pincode` answers with the shared `PincodeResponse`. It takes the payment mode (`prepaid` or `cod`), the piece's variant (`variant_id[]`), whose dispatch days the promise counts, or the checkout's bag (`cart_id`, the caller's own cart, read from the query and nowhere else), whose pieces and total decide cash on delivery. The PIN rule is checked before anything is read. The limit of lesson 86 counts 120 checks a minute for each shopper's address.
- `apps/backend/src/lib/serviceability.ts` turns the courier's answer into the store's: the place, whether the PIN is served, cash on delivery through one decision (`lib/cod-offer.ts`, the old offer's rules), and the promise.

## The promise

- The parcel leaves by the next dispatch day after the pieces' longest lead time: Monday to Saturday, minus the store's holidays. The window adds the couriers' fewest and most days, and two festive days. A piece made to order counts its own lead time; anything else at least two dispatch days.
- The holidays live in the store switches, version 3, in the store's metadata. `setup-store` writes empty switches when a store has none; the seed writes 2026's national holidays (26 January, 15 August, 2 October) while the switches hold no holiday, and never replaces a list the operator wrote. Switches the lookup can't read count no holidays and log one warning; the seed refuses them with how to fix them.
- The promise is frozen onto an order by the payment attempt, slice 58. Until then an order's page shows no promise.

## What counts as Shiprocket's no

- A 404, an empty list of couriers, or a 200 with `"status": 404` in its body. The last is what the live API says: on 15 December 2026 the owner's API user asked about 999999, a PIN nobody has, and it answered 200, "No courier service available between 723155 and 999999". The old store waited for that proof (its ADR 189) and read such an answer as an outage, so its page said "We deliver" and an online payment passed. This store did too, until the same day.
- The directory words a PIN it doesn't know as a refusal: the live API answers 500, "City/State not found for this pincode", and its published collection a 403. Both are an unknown PIN, asked once and kept a day. Any other 500 is an outage.

## When Shiprocket can't answer

- Paying online fails open: the PIN reads as served, with no dates, and the checkout says the date comes by email once the order is packed. Cash on delivery fails closed: nobody vouched for the PIN.
- A PIN is unserved exactly when the answer says not served and names no cash-on-delivery reason. During an outage, a bag the cash rules refuse anyway answers that rule's reason on the route and at the cash order alike.
- A wrong Shiprocket password is a setup error, not an outage: the route and the payment start answer 500, and the pages say they couldn't check and keep the PIN.

## Every payment asks

- A cash order and every payment start refuse a PIN nobody serves, with the shared codes `unserviceable_pincode`, `cod_unavailable_at_pincode` and `serviceability_unavailable`. The payment-sessions route refuses it for every way of paying. Pay asks the PIN route again before it reuses a payment session that an earlier press opened, so a changed address can't ride an old session to an unserved PIN.
- An owner-checked route that finds a `cart_id` that isn't text answers 404, and the PIN route's owner check reads only the query's `cart_id`. Before this, a body `cart_id` could pass the check while the route read another shopper's bag.

## The storefront

- A piece's page has a delivery check under the buy row: a client island keyed on the chosen option, a Server Function that reads the piece and asks the route, and the answer in a status region that is there before any answer. A failed read of the piece answers like a failed lookup and keeps the PIN (the old store's bug 669).
- The checkout fills the city and the state from the PIN, shows the Delivery panel with the dated window, puts the PIN's own answer under its field, and offers cash on delivery only once the PIN is answered for the bag. A saved address's PIN is asked before the page draws. While a PIN is checked, the delivery check's waiting box holds the panel's room.
- The ways to pay post as `payment_mode` (`razorpay` or `cod`), the radios themselves, so cash still works without JavaScript. A way not offered is `aria-disabled`, so a keyboard reaches it and its reason.
- DESIGN.md takes three lines the owner approved on 15 December 2026: the checkout's waiting box, city and state under the PIN at every width (the PIN 160px, 180px from 768px), and how an error and a plain answer look inside the delivery check.

## Tests

- Brought whole, with their later slices waiting: the old `client.unit.spec.ts`, `lookup.unit.spec.ts` (as `lib/__tests__/serviceability.unit.spec.ts`), `checkout/__tests__/cod.unit.spec.ts` (as `lib/__tests__/cod-offer.unit.spec.ts`), `http/pincodes.spec.ts` with its Shiprocket stand-in, shared `contracts/pincodes.test.ts` and `india/index.test.ts`, the rest of `dates.test.ts`, `lib/delivery.test.ts` (as `delivery-check.test.ts`) and `actions/delivery.test.ts` (as `actions/delivery-check.test.ts`). The cases marked slice 40 in the checkout's tests, the piece page's test, `browse/product.spec.ts`, `bag.spec.ts`, `seed.spec.ts` and `env.unit.spec.ts` run.
- Old cases changed, each because it pinned how the old store was built: `india.test.ts` imports this store's names and drops a PIN with spaces round it, which this store's rule refuses; two warehouse cases read this store's warehouse, its first stock location (ADR 0114); the unknown PIN is kept a day; `pincodes.spec.ts` reads the limit's `Retry-After` header and asks this store's stand-in; the delivery check's words say "Reaches" on both pages and the checkout's outage sentence; a way to pay not offered is `aria-disabled="true"` where the old cases read `disabled`; `product.spec.ts` counts three empty status regions.
- The store's own: one sign-in for two calls at the same time, with no token and after a 401 on both; a refused sign-in left alone for 15 minutes; and an outage at sign-in tried again at once. The live API's own answers for 999999, in the client's cases, the fake and the backend tests' stand-in.
- Moved to another slice: setup-store's "warehouse's link to Shiprocket" case to slice 65, with the provider; `bag.spec.ts`'s case of the quantity buttons with the page's scripts blocked to slice 84, since this store's steppers are script buttons and the case never read a PIN.
- Each Jest worker uses a Redis database of its own, from 2 up, so the courier answers a test caches never reach the owner's backend (database 0) or the browser tests (database 1).

## Settings

- `SHIPROCKET_EMAIL` and `SHIPROCKET_PASSWORD`, both or neither, go in `apps/backend/.env`. A password of letters, digits and `@ % ^ * _ . ! + -` goes in as it is; one with a `#` or a `$` needs the form `.env.example` shows. Without them the PIN check, a cash order and a payment start stop with a setup error, as in the old store.
- `SHIPROCKET_API_BASE_URL` sends the calls to the fake; production refuses it (ADR 0118's list). The browser tests and the speed run point it at the fake on port 4010, the backend's own tests at an in-process stand-in.

## Consequences

- Shiprocket has no sandbox. The owner's development API user talks to the same API production will, and a lookup books nothing and costs nothing.
- The fake answers as Shiprocket's published collection shows it, and a PIN nobody serves as the live API answered on 15 December 2026. Nothing checks the rest of it against Shiprocket. An Issue keeps that, with the rest the reviews left for later.
- The owner's development store needs one `setup-store` run and the seed for its switches and holidays.
