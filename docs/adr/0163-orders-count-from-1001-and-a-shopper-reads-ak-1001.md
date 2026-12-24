---
status: accepted
---

# Orders count from 1001, and a shopper reads AK-1001

Medusa numbers every order from a Postgres sequence that starts at 1, so the live store's first buyer would read "Order 1" and know they are the first. The owner chose on 22 December 2026 that orders count from 1001, and that a shopper reads the number as AK-1001 everywhere. What the backend stores stays as Medusa has it. It has to be live before ordering opens, since a number a buyer holds never changes.

## The counter

- A one-time script in `apps/backend/src/migration-scripts/` moves the sequence behind the order's `display_id`, so the next order is at least 1001. It takes the higher of the sequence's last value and 1000, so it never moves the counter back, and a second run changes nothing.
- `medusa db:migrate` runs it once, after the migrations and the links, and records it in `script_migrations`. The deploy already runs that command before the new containers start. A script that fails stops the deploy, and the store runs on as it did.
- It runs on every database, not on production's alone. An order that exists keeps its number: the Mac's development database, whose highest is 39, gives 1001 next.
- Any order takes the next number, the owner's own trial on the live store included. If that trial is AK-1001, the first buyer's order comes after it. The counter is never moved back, since two orders could then have one number.

## The number a shopper reads

- One function in `packages/shared`, `orderNumber`, writes 1042 as `AK-1042`, and every place below calls it. `displayIdOf` beside it reads either form back. The database, the contracts and the routes keep the plain number, `display_id: 1042`.
- **AK-1042** is what a buyer or the accountant receives: Your orders, the order's page, the confirmation and the emailed link's page, with their sentences ("Message us with order number AK-1042"); what the WhatsApp and Email buttons write; every order email, in its subject, its preview and its text; the invoice's and the credit note's PDFs, with the declaration; and the GST register's order column, which becomes text.
- The operator's new-order alert says AK-1042 too, so a search of the inbox finds the number a buyer quotes.
- **#1042** is what the operator reads in Admin, where Medusa draws it. The store's own section there, the workflows' refusals, the scripts' output and the backup's report keep the `#`, so they match it. Admin's search finds an order by 1042, and not by AK-1042.
- `issue-invoice` and `tax-corrections` take either form, `1042` or `AK-1042`, since the operator often copies it from an email.
- Shiprocket's reference is `AK-1042` already, and `AK-1042-2` for a parcel booked again (ADR 0141). It calls the same function and doesn't change.

## Why 1001 and not 1

- "Order 1" tells a buyer that nobody bought before them.
- The old store sent its orders to the same Shiprocket account as `AK-1`, `AK-2` and on. Shiprocket makes no second order under a reference: it answers with the one it has. Create shipment took that for its own (Issue 301, item 1), and since ADR 0192 it looks first, and books another's number as `AK-…-2`. The old store counted from 1 and had its ordering open for two months, so 1001 should be above every number it used. Nobody has looked up its highest, so Issue 301 still stands.

## Old cases that change

`CONSTRAINTS.md` says nobody deletes a failing test. The cases that read the number as a shopper or the accountant does expect AK-1042, and the owner's decision above is the reason they change:

- The storefront's `order-view-page.test.tsx`, `confirmation-page.test.tsx`, `account-orders-page.test.tsx` and `lib/order.test.ts`.
- The backend's `order-emails.unit.spec.tsx` and `refund-email.unit.spec.tsx` with their snapshots, and the invoicing module's `pdf.unit.spec.ts` and `register.unit.spec.ts`. Cases that wait for a later slice read AK-1042 too.
- The scripts' `issue-invoice.unit.spec.ts` and `tax-corrections.unit.spec.ts`: how to run each one now names both forms.
- The lines that read an email's subject or words in `checkout-confirm.spec.ts`, `courier.spec.ts`, `credit-note.spec.ts` and `reconcile.spec.ts`, and in the browser tests' `inbox.ts`.
- `order/order.spec.ts`: the order's heading and its WhatsApp link, with a new line that the browser tests' own orders count from 1001.
- `checkout/form.spec.ts`, `checkout/confirming.spec.ts`, `checkout/pay-online.spec.ts` and `browse/pages.spec.ts`: the confirmation's heading.

These stay as they are, and hold the other half of the rule: `admin/order-operations.spec.ts` (the `#` in Admin), and `shipping.unit.spec.ts` (Shiprocket's reference).

## Considered options

- **Medusa's `custom_display_id`.** Admin never draws it. A search there does read it, so an order could be found by AK-1042. But Medusa asks for its value before Postgres has given the order its number, so each order would need a second write, or a counter of the store's own whose digits differ from Admin's. The owner kept Medusa's number.
- **The invoices numbered after their orders,** or their PDFs named after them, so that an order's invoice is quicker to find. GST asks for consecutive numbers (CGST Rule 46), and an order can be cancelled before it has an invoice or ship after a later one. The owner kept the invoices' own series and file names as they are (ADR 0140): the order's number is on the PDF and in the register, and Admin's order page links its invoice.
- **Moving the sequence in a migration of one of the store's own modules.** The order's table is Medusa's, and the store's modules own only their own tables.
- **Moving it in `setup-store`.** That script runs again by hand whenever the store's setup changes, and this has to happen once, before an order can.

## Consequences

- An order's number can skip: Postgres never takes one back from an order that failed to save. GST's rule on consecutive numbers is for invoices, which have their own series (ADR 0140), so AK-1001's invoice may be AK/26-27/000001.
- The invoices' series is the old store's too, but no number there can repeat: the owner confirmed on 22 December 2026 that the old store issued no invoice in the financial year 2026-27 (Issue 356).
- After v0.4.0 is live, one read-only query on the server shows that the counter stands at 1000 or above, before ordering opens.
- A restored backup brings the counter back with it, and a number already emailed could be given out again. The runbook's step for that is Issue 319, item 3.
- Going back to v0.3.0 leaves the counter where it is, and that version prints "Order 1001".
- A PDF is drawn at each download (ADR 0140), so an invoice issued before this says AK- the next time it is drawn. The live store has never had ordering open, so this touches the Mac's test invoices alone.
- The browser tests' stack runs `db:migrate`, so its orders count from 1001. Medusa's integration test runner doesn't run the scripts, so those orders still count from 1.
- This replaces ADR 0140's words "Order 1042" on the PDF. The rest of that record stands.
- No package is added.
