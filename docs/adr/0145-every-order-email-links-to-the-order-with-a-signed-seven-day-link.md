---
status: accepted
---

# Every order email links to the order with a signed seven-day link

Slice 68 in round 3, Issue 58. Every order in this store is placed by an account (ADR 0098), and until now its emails linked to the account's order page, `/account/orders/<id>`, which asks a shopper who isn't signed in to sign in first (ADR 0139). The help page already promised more: a link that opens the order without signing in, for 7 days from the latest email. The old store built that link (its ADRs 0195 and 0176). This store does the same, with the changes below.

## The token

- `lib/order-link.ts` signs a token for one order: base64url JSON of the order's id, the scope `view` and the second it ends, then a dot, then an HMAC-SHA256 of that body under `ORDER_LINK_SECRET`. `orderEmailToken` makes one that ends 7 days after it is made (`ORDER_EMAIL_LINK_DAYS`); `verifyOrderToken` answers the order's id only for a token whose signature this key made, compared in constant time once the lengths agree, whose body is that shape and whose second has not passed. Anything else is null, and the body says nothing a shopper doesn't already know.
- `ORDER_LINK_SECRET` is one of the store's own secrets (`config/env.ts`): required, 32 characters or more, never a placeholder. The token is the only proof the link asks for, so the secret is the link's whole strength. Changing it stops every link already sent, which is how the operator revokes them all at once. No database row holds a token.
- The old store also put a 24-hour token on the checkout's answer, for a guest's order cookie. In this store only a signed-in account checks out, and the confirmation page reads the order through that account (ADR 0101), so the attempt's order stays `{ id }` and no token is made at checkout. The old cases that read the view through the attempt's token read it through the emailed link's.

## The emails

- The confirmation, the shipped email, the cancelled email and the refund email link to `<STOREFRONT_URL>/order/<token>`, with a token made when the email is sent, so every new email about the order brings a fresh one. Under the link, "The link works for 7 days." The number comes from `ORDER_EMAIL_LINK_DAYS`, so the words and the token can't drift apart. The operator's alert keeps its link to Admin. Under the link, the line says where the order is once the link has run out: "After that, sign in to see it in Your orders." The owner chose on 19 December 2026 that DESIGN.md's order emails line names it.

## The backend's two routes

- `GET /store/order-links/:token` answers the order view, the same `OrderViewResponse` the account's order route answers, read with the order's id alone (`lib/order-view.ts`).
- `GET /store/order-links/:token/invoice` answers the order's invoice PDF as a download named after its number, rendered on demand as the account's invoice route renders it (ADR 0140). The shopper is never offered a credit note (ADR 0144).
- Both answer 404 alike for a token that fails, an order that is gone or a draft, and an order with no invoice yet, so a caller learns nothing from the difference. Both are `/store` routes, so the storefront calls them with its publishable key, as every read.

## The storefront

- `GET /order/[token]` is the link. It asks the backend for the order and moves the token into the order cookie, `ak_order` (`__Host-ak_order` over https): httpOnly, SameSite Lax, the whole site, 24 hours (`ORDER_VIEW_TOKEN_HOURS`). It answers 303 to `/order/view` with `Cache-Control: no-store`, so the token leaves the address bar at once and is never a page's referrer. A browser's history list may still keep the link. A token the backend refuses clears the cookie, so the page says where a fresh link is rather than showing an older order. A token of the wrong shape is refused without asking the backend (ADR 0034's rule for a read's path). A backend that can't be asked is no verdict on the token: the cookie keeps it for the page to ask again, and the failure is logged as `order_link_exchange_failed` until Sentry (lesson 136). The cart cookie stays as it is.
- `/order/view` renders the order from the cookie at each request, behind a skeleton of its head in the static shell (ADR 0048). It is the account's order page's view (ADR 0136) without the account's frame, with the order link's note, "This link works for 7 days from your latest email", after the record, as DESIGN.md's order page line has it; the account's page has no note. Without the cookie it says the link has run out or was opened in another browser, and points to the newest email or Your orders, with a link to each beside Help and contact: every order is always in its account. The owner chose on 19 December 2026 that DESIGN.md's order page line describes this state. It is kept out of search, as `robots.txt` already keeps `/order`. A signed-in buyer who opens the link sees `/order/view` too.
- `/order/view/invoice` streams the PDF behind the cookie, as the account's invoice route does, and sends the shopper back to the page without one. A backend that fails is logged as `invoice_read_failed`, and the page comes back with its "We couldn't get your invoice" notice.
- Sign out clears the order cookie with the session and the cart, so a shared phone keeps none of them.
- The confirmation page gains "What happens next", with WhatsApp and Email, while the order is placed, so a cancelled or packed order's confirmation never says it can still be cancelled; and the order note "Come back to this order any time", which adds "It's always in Your orders.", as DESIGN.md's confirmation line has had them since the old store.
- The speed run loads `/order/view` cold, with no cookie, under the order pages' budget. Its words stream in behind the skeleton, so its LCP comes from the slowed load, as for the other pages that stream (ADR 0101).

## The lines' facts

- Until now the order view never read a line's facts: every line said no option, nothing included, not made to order, and returnable, though the lessons that brought the facts (slices 28 to 32) were done. So a made-to-order piece's order page offered a 7-day return, and the old checkout cases that read a line's facts through the link failed. The view now reads them as the old store's did, the option named as the bag names it, and every order page and email shows them. Like the old store's, it reads the facts as they stand, not as they were when the order was placed: the lesson's Issue asks whether an order should keep its own.

## Old tests

- Brought whole: `lib/__tests__/order-link.unit.spec.ts` (its 24-hour case reads 7 days), the storefront's `app/order/[token]/route.test.ts` and `app/order/view/invoice/route.test.ts`, `lib/data/order.test.ts` (its reads renamed beside the account's), the order cookie's case of `cookies.test.ts`. Turned on: the shared lifetimes, five `checkout-confirm.spec.ts` cases, two `courier.spec.ts` cases, three `order-view-page.test.tsx` cases and the confirmation's "What happens next".
- The old browser journey, `tests/e2e/order/order.spec.ts`, comes whole in the checkout project: the link is read at the fake SES, the confirmation is the account's page (ADR 0101), and its check that the order page fetches no script its cold load doesn't compares the scripts each page's own HTML names. Next.js 16 also prefetches the home page's index segment from the order page, with the home page's scripts, which belong to the home page.
- Deleted: `pending-page.test.tsx`'s "grants nothing to an attempt that is not this cart's, or without a cart". It pins a guest's cart cookie, which this store doesn't have; the store's own case beside it covers an attempt that isn't the shopper's.

## Consequences

- A link sent to the wrong inbox, or forwarded, opens the order for 7 days: the name, the address, the phone, the pieces and the invoice. That is the old store's trade, and the help page says it. The operator's one lever is a new secret, which ends every link.
- The link's invoice renders the PDF on each call, so an order's downloads are counted, 20 in 10 minutes whichever email's link asks, as the account's are counted per customer (ADR 0140).
- The token is in two request paths, `/order/<token>` and `/store/order-links/<token>`, so a log that writes paths holds it: production logs at `info` (lesson 131), and Sentry scrubs both (lesson 136).
- What waits: Sentry (lesson 136) for the two failure lines; the delivered email and reviews (slice 73), whose link is the account's.
