---
status: accepted
---

# An order sends its confirmation to the account and its alert to a setting of its own

Slice 63 in round 3. Until now an order made no email: the shopper read the order on its page, and the operator found it in Admin. The old store sent two emails when an order was placed, the shopper's confirmation and the owner's alert, each once, and this store needs both before the shipped, cancelled and delivered emails of later slices. The owner chose on 18 December 2026: the alert goes to a setting of its own, the confirmation's button opens the order on the account's page until the order's signed link, the confirmation greets the account's first name, and DESIGN.md gains a line for the order emails.

## When they go

- Medusa's cart completion emits `order.placed` with the order's id once the order exists, on every way to an order: cash on delivery, Razorpay's confirm, its webhook and the job that finishes late payments (ADR 0138). One subscriber, `subscribers/order-notifications.ts`, listens to it.
- `lib/order-notifications.ts` sends the confirmation under `order-confirmed:<order id>` and the alert under `owner-order:<order id>`. Medusa's Notification module sends nothing for a key it has sent, so an event that comes twice sends each email once (ADR 0127).
- An order whose `no_notification` switch is on sends neither. An order that has gone sends neither and logs one warning line.
- The two are sent apart: one that fails never holds back the other, and the subscriber throws once both have been tried, with both failures when both fail. Medusa's local event bus never retries a subscriber, so a failed email stays a failed row naming the order, and the log says so. The event bus that retries comes with production in round 4, and Sentry's report with slice 79 (lesson 140).
- The emails read the order through `readOrderRecord` in `lib/order-view.ts`: the order's view, as its page shows it, with `no_notification` and the customer the order belongs to, in one Query read. The account's own routes still read the view alone.

## Who gets them

- The confirmation goes to the email of the account that placed the order, which Register confirmed with a code (ADR 0130), never the order's own email: Medusa lets a signed-in shopper set a cart's email to anyone's, so the order's email could send the store's mail to a stranger. ADR 0138's refund email follows the same rule. An order with no account sends no confirmation and logs a warning. Once the account is closed, the order's emails go to the email that the order holds, which the close has seen to (ADR 0217).
- The confirmation greets the account's first name, not the delivery address's, which can be someone else's when a piece is a gift. Without a first name it says "Thank you".
- The alert goes to `ORDER_ALERT_EMAIL`, a new setting, in place of the old store's support address from the business record. In development SES's sandbox delivers only to verified addresses, and the owner wants the alert at one of theirs; in production the setting is required. Without it in development, the alert isn't sent and the backend logs one warning line naming the setting; the confirmation still goes.
- The alert names the shopper's email, the account's.

## What they say

- The words are the old store's email boards, in this store's frame (ADR 0127): the pieces and the sums in a khadi panel, a jute hairline before the totals, bold subheadings, and one haldi pill. DESIGN.md's Emails section gains "The order emails" to say so, on the owner's yes. On the same yes it gains a line for the error page's phone notice, and the payment-confirming page's line says where its email note shows.
- The confirmation's pill, "See your order", opens `<STOREFRONT_URL>/account/orders/<order id>`, which asks a shopper who isn't signed in to sign in. The old store's signed 7-day link, which opens without an account, comes with slice 68 (lesson 129), and with it the line that says how long it works.
- The alert's pill, "Open the order in Admin", opens `<ADMIN_URL>/orders/<order id>`. `ADMIN_URL` is the old store's setting: Admin's address as the operator opens it, required at run, https on a public host in production.
- `STOREFRONT_URL` and `ADMIN_URL` refuse a user or password, a query, a fragment and a `*` host, whatever `APP_ENV` says: every email link starts from them, so a password in one would reach every inbox and every notification row.
- A line's photograph is the piece's thumbnail at 64 px wide, in its own shape: a mail app can't crop it, and the store has no cropped copy until Cloudflare's resizer works on the store's domain (ADR 0115). An address that isn't http(s) shows no photograph, and the email still goes.
- The payment sentence (`paymentSentence`), the window with its weekdays (`formatWindowWithWeekdays`), a line's words (`lineWords`), the pieces counted (`pieces`), the ways to pay by name (`PAYMENT_METHOD_NAMES`) and "Prices include taxes." join the shared package, since the emails and the pages write them alike. The storefront's own copies go.
- The confirmation promises two emails that come later: "We'll email you when it's on its way" (the shipped email, slice 66) and, for an order with no delivery promise, the delivery date once it is packed. Until those slices the store keeps neither.

## The storefront

- The confirmation page says "We've emailed the details to" the account's email, which breaks rather than widen the notice. The payment-confirming page says the email follows either way and, in its tracker and its order note, where the copy goes. The error page asks a phone "Were you paying?" and points to the email, before anyone pays twice, and since ADR 0204 a laptop too.
- Each page reads the address with `readAccountEmail` (`lib/data/account.ts`), from the account read the header already makes in the same render, never from the order's or the cart's own email. A read that fails is reported once, and the pages fall back to the old store's words for no address. A render Next.js stops, such as the static shell's prerender, isn't a failed read: the read hands Next.js's own error back with `unstable_rethrow` before it reports anything.

## The old tests

- Brought whole: `order-emails.unit.spec.tsx`. The confirmation's data carries the account's first name and its pill the account's order page. Its shipped, cancelled and delivered cases wait for slices 66, 67 and 73, and their snapshots come back with them. The snapshot's text differs from the old one in the pill's address and the 7-day line alone.
- `checkout-confirm.spec.ts`: both `slice 63` cases run; the alert's address is the tests' `ORDER_ALERT_EMAIL`, the shopper's inbox is read for the confirmation alone, beside the code email Register sent, and the fake SES stands in for Mailpit. A case of the store's own sets the cart's email to a stranger's and finds the confirmation in the account's inbox alone.
- `reconcile.spec.ts`: the order email's assertion is back.
- `env.unit.spec.ts`: the `slice 63` case runs for the settings the store has; its `PUBLIC_API_URL` line waits for slice 82, the production Compose file.
- The shared `dates.test.ts` and `order.test.ts`, the storefront's `confirming.test.ts`, `pending-page.test.tsx`, `confirmation-page.test.tsx` and `error-state.test.tsx`, and `tests/e2e/checkout/confirming.spec.ts`: their `slice 63` cases run.

## Consequences

- The shopper hears from the store the moment an order exists, and the operator without watching Admin.
- A notification row keeps the order's facts it was written from, the address and phone among them, as the old store's did, so a resend renders the same order.
- Until round 4, an email that fails is not tried again on its own; the operator sees the failed row and the log line.
- Two settings join `apps/backend/.env`: `ADMIN_URL` at once, since the backend refuses to start without it, and `ORDER_ALERT_EMAIL` for the alert.
