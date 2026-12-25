---
status: accepted
---

# The order's page reads the order view of the store's own route

Until lesson 96, the order's page read the shopper's own order list from Medusa's Store API, `GET /store/orders?id=<id>` with the shopper's token, and the storefront shaped it (ADR 0009). That read can't give what the old store's page shows: the fulfilment's days for the timeline, each refund, and later the invoice, the delivery promise and the courier's scans. Medusa's `GET /store/orders/:id` also answered the whole order, with its email, phone and address, to anyone who had the id and the publishable key, and its transfer routes did the same for any customer's token (Issue 52).

## Decision

- `GET /store/customers/me/orders/:id` answers an order to its own customer as the order view: `OrderViewResponse` in `packages/shared/src/contracts/order-view.ts`, the old store's contract. Medusa's own `authenticate("customer")` stands in front of every route under `/store/customers/me`, so a request with no customer's token answers 401. The route reads the order with Query by its id and its customer together, so another account's order and an id that names none answer the same 404. A draft order is left out, as Medusa's own order routes leave it out.
- `apps/backend/src/lib/order-view.ts` makes the view in one Query read: the lines, the address with its landmark, the payments with their refunds, and the fulfilments. The stage comes from the newest fulfilment the operator hasn't cancelled: placed without one, then packed, on its way and delivered by its dates. Since ADR 0206 one of several parcels says where the order stands, and a parcel can be coming back or back. The timeline's steps follow the old store's `orderSteps`.
- The contract keeps every field of the old one. Until their slices, the route answers each as nothing: a line's option and what is included (slice 27), the delivery promise (slice 40), the operator's record of the phone call and the parcel (slice 65), and the invoice (slice 64). A line's photograph has empty words until slice 27 gives it its own, since the title beside it names the piece. A cash order placed before lesson 95, through Medusa's own system provider (ADR 0008), reads as cash on delivery.
- `refuseOthersOrders` (`apps/backend/src/lib/orders.ts`) runs on `/store/orders/:id` with no method, so it covers the read and the four transfer routes. Any caller but the order's own customer gets 404, in Medusa's own words for an order it doesn't have. The store's pages call none of these routes.
- The storefront reads the route with the shopper's token (`readOrderView` in `lib/data/order.ts`), and the page is the old store's confirmation (`components/order/`): "Order placed", the chalk thanks, the order's number, the line under it, the cash call's panel, the timeline, the pieces, Delivery and Payment, the sums with each refund under the total, and Keep browsing the stall. Its static shell holds a skeleton of the page, and the order streams in behind it, so the page answers at once. Without a session the backend accepts, Sign in looks at the session again and comes back (ADR 0094). A signed-in shopper whose account has no such order reads "Your order" with a sentence that says so, and Keep browsing the stall.
- The tab's title is "Order placed", as the old store's, so the page's metadata waits for no read.
- DESIGN.md's Rupee Rule takes what the old tests pin, by the owner's yes on 10 December 2026: paise when an amount has them (₹4,912.63), and one amount below zero, an amount taken off, a discount or a refund, written with the minus sign U+2212 before the rupee sign (−₹100).

## Tests

- The shared package: the old `order.test.ts` whole, its token lifetimes waiting for slice 68 and its payment sentence for slice 63; the old `order-links.test.ts` whole, as `contracts/order-view.test.ts`; the old `dates.test.ts`'s cases for the days the page writes, the rest waiting for slice 40. `deliveryAmount` takes paise, as every amount of the store does, so its case hands it paise.
- The backend: the old `order-view.unit.spec.ts` and `order-steps.unit.spec.ts` whole, with two cases of the store's own for how an order was paid; `order-view.spec.ts`, the store's own: the view to its customer, 404 to another account and to no order, 401 with no token, a refund under the charged total, a cancelled order, and Medusa's read and four transfer routes closed to everyone else.
- The storefront: the old `lib/order.test.ts` whole, the words of the order link's page and the account's waiting for slices 56, 64, 65, 68 and 73; the old `confirmation-page.test.tsx`; and the timeline case of `control-edges.test.tsx`, which waited for this slice.
- `confirmation-page.test.tsx` changes where it pinned the old page's way of reading. The old page read the order of an order cookie, and its last case asked for a number that wasn't the cookie's. It now asks for an account with no such order, and for no session, which goes to Sign in. A photograph is a plain img (ADR 0060), so `getImageProps` stands in for next/image and an img carries its width and height. Its email case waits for slice 63, and its "What happens next" case for slice 68.
- The old `order-view-page.test.tsx` comes with slices 56 and 68: each of its cases renders the order link's page or the account's.
- The speed budget's `/order/confirmed/1` row loads with a session: the old page told a visitor without its cookie how to find the order, and ours tells a signed-in shopper whose account has no such order.
- That row takes its LCP from the load with Chrome slowed, as a photograph's page does (ADR 0044), and its other numbers from the estimate. Its largest paint is the sentence under "Your order", which streams in behind the skeleton, and React 19.3 shows what streams in no sooner than 300 ms after the page's first paint. In Lighthouse's fast load the scripts have run by then, so the estimate counts them all: pull request 228's check read 2,543, 2,561 and 2,595 ms there, over the 2.5 s line, where the fast loads that painted the sentence in the first paint read about 0.9 s.

## Considered options

- A route of the store's own that answers the old contract. Chosen by the owner: slices 56 and 68 answer the same view.
- Keep reading Medusa's order list, and grow the storefront's mapping. Rejected: refunds, the shipment and the invoice need fields the Store API doesn't answer in one call.
- The order's number in the address, as the old store. Rejected: ADR 0009 keeps Medusa's id, which nobody can guess.
- Redirect a visitor's request for another account's order to Sign in. Rejected: a signed-in shopper would loop.

## Consequences

- The check's slowed pass loads one row more, three loads of about 22 s.
- Issue 52's last open read is closed. Medusa's `POST /store/returns` still takes any order's id with no token (Issue).
- "We've emailed the details" waits for the order emails (slice 63), and "What happens next" with its two ways to write and the order's link for the order link (slice 68). The business record's support contact comes with the information pages (slice 46).
- The cash call's panel says the store calls before it packs a cash order. The operator records the call in Create shipment (slice 65); until then the panel shows while the order is placed.
