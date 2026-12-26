---
status: accepted
---

# Credit notes for refunds, returns and cancellations, cancelled invoices, and the GST register

Slice 67 in round 3. Since lesson 125 (ADR 0140) an order can have a GST invoice, and since lesson 126 (ADR 0141) Create shipment issues it before the parcel leaves. Money that goes back to a shopper, a piece that comes back, and an order cancelled after its invoice change what that invoice should report. GST corrects an invoice with a credit note: a document of its own, numbered in its own series, naming the invoice it corrects. The old store did this on Medusa's own events with one rule (its ADRs 0133 and 0238). This store does the same, with the changes below.

## One rule on Medusa's own events

- The `invoice-credit-note` subscriber listens to `order.canceled` (the order's id), `payment.refunded` (the payment's id; the payment's order is read through Query) and `order.return_received` (the order's and the return's ids). Each reads the order as it stands (`lib/tax-corrections.ts`) and applies one pure rule, `taxCorrections` in `modules/invoicing/corrections.ts`. The rule does nothing for an order with no issued invoice.
- A refund counts once Medusa marks it `succeeded`. Medusa 2.23.1 writes a refund `pending` while it asks the provider, and soft-deletes one the provider refused.
- **Cancelled.** An order cancelled before any fulfilment carried `shipped_at`, in the IST calendar month of its invoice, has its invoice cancelled: it keeps its number and its snapshot, and its status becomes `cancelled`. Cancelled in a later month, the invoice stays issued, since that month's GST return may already report it, and one credit note, reason `cancellation`, takes back what it has left. Medusa's `canceled_at` decides the month, not the time the event is handled.
- **Cancelled after a credit note.** The old store cancelled the invoice in its month even when a refund's credit note already answered it, so the register showed a cancelled invoice and a credit note against it, taking back tax on a supply nobody reported. In this store an invoice that any credit note answers is never cancelled: its cancellation credits what it has left, as in a later month. All of an order's corrections run under one lock, `tax:<order id>`, so a refund's note and a cancel can't race. The owner was asked to confirm this at the handover.
- **Refunded.** Every refund of the order no credit note answers gets one, oldest first, but for money that its invoice left out, and for one while the invoice is still to be replaced (ADR 0192). A cancelled order's refunds are left to its cancellation. The reason is `rto` when a return received before the refund came back with the return reason "Returned to origin" (`rto`, which `setup-store` makes since ADR 0143), `return` when another return did, otherwise `refund`.
- **A return received** with no payment captured (a cash order returned to origin) gets one credit note for what came back, `rto` or `return` by its reason. A paid order's return waits for its refund, so a credit never comes before the money moves.

## What a credit note takes back

- `creditNoteSnapshot` (`modules/invoicing/credit-note.ts`) lays the amount over the invoice's own lines, so every rupee is reported under its line's HSN and rate. An invoice line names its order line (`item_id`), so a returned piece finds its line.
- A refund after a return fills the returned pieces first, up to what came back, then delivery, then the other pieces. With nothing returned, it fills the pieces, then delivery. A group takes the whole of what it has left, or shares the rest in proportion, rounded down, with a paisa each to the largest remainders. Earlier notes of the invoice count against each line, so nothing is credited twice, and the note that closes a line takes exactly what the line has left: the old store split again there, so a line credited over several notes could end a paisa off its invoice.
- A return with no payment credits what came back, plus delivery once every invoiced piece is back: a whole invoice for a return to origin.
- Pieces back are read from Medusa's `received_quantity`, which in 2.23.1 already counts the damaged ones. The old store added `damaged_quantity` to it and so counted a damaged piece twice.
- More than the invoice has left is refused, and so is an earlier note of the invoice whose lines can't be read, rather than credit its amount twice.

## One note per refund, return or cancellation

- `refund_ref` holds the Medusa refund's id, the return's id for a return with no payment, or the order's id for a cancellation. `issueCreditNoteWorkflow` looks for a note answering the same reference inside the series lock and returns it, and the partial unique index on `refund_ref` (ADR 0140) is the backstop. A replayed event issues nothing more.
- Credit notes are numbered in the series `AKCN` through `withNextNumber`, as `AKCN/26-27/00007`, consecutive in their financial year.
- No migration: lesson 125's `tax_document` table already holds the credit notes' columns and index, and `CREDIT_NOTE_REASONS` already names the four reasons.

## The documents

- A cancelled invoice's PDF keeps its number and lines, says Cancelled in its details, its title and every page's running head, and has no declaration page, since no parcel leaves.
- The credit note's PDF shares the invoice's layout: titled Credit note, its number and date, the invoice it corrects with that invoice's date, the order, the reason in words ("Return to origin", never "RTO"), the payment, the tax split and the reverse charge. It has no declaration page.
- `GET /admin/orders/:id/documents/:kind` takes `?number=` (the shared `OrderDocumentQuery`), so each of an order's credit notes has its own address; without it, the latest of the kind by its date, since sequences start again each financial year.
- Admin's Order operations lists an order's credit notes after the invoice, oldest first: number, reason, total, when, and a link to the PDF. The shopper is never offered a credit note: the order page shows a cancelled invoice as cancelled (lesson 125), and credit notes are the operator's.

## The emails

- `order-cancelled`, once per order on `order.canceled`, when the order is cancelled: that everything paid is being refunded, or that there is nothing to pay. What had gone back before the cancellation is named apart (ADR 0205).
- `refund-initiated`, once per refund on `payment.refunded`: an online refund's 5 to 7 working days, back to the account it came from; a cash refund already sent by UPI, with its reference (UTR) from the refund's note. A cancelled order's refunds are left to the cancelled email.
- Both go to the account that placed the order and greet its first name (ADR 0139), skip an order that asked for no notification, follow DESIGN.md's order emails line, and link the order on the account's page until the signed link (slice 68).

## The GST register

- `npx medusa exec ./src/scripts/gst-register.ts -- --from 2026-11-01 --to 2026-11-30 --out gst-register-2026-11.csv` writes one CSV row per line of every invoice and credit note issued in the period (IST days, both ends included), delivery included, in number order per series: number, IST date, kind, status, order, the corrected invoice, reason, place of supply, supply type, description, HSN, quantity, rate, and taxable value, CGST, SGST, IGST and total in rupees. A cancelled document is listed with its status, a skipped number as one row with its number alone.
- Without dates it writes the previous IST month. It reads the documents' snapshots only, so its sums are theirs. A text cell that starts with `=`, `+`, `-` or `@` is written with a leading `'`, so a spreadsheet never reads it as a formula. `gst-register-*.csv` is git-ignored, and the file is written readable by its owner alone.
- The operator sends it to the accountant each month. There is no Admin page for it, as in the old store.

## When a correction fails

- A correction that fails is logged as `tax_correction_failed order_id=<id> correction=<kind> cause=<why>` at error level, as a failed refund is `refund_failed`, until Sentry (lesson 136). The cause is a Medusa error's own words, otherwise only the error's name and code, so no database text with a buyer's address reaches the log; `courier_event_failed` now reads its cause the same way (`causeOf` in `lib/errors.ts`). Medusa's event bus still logs the raw error itself, which Sentry's scrub must cover (lesson 136). The other corrections of the order still run, and the error is thrown again for Medusa's event bus to log.
- Medusa's local event bus never retries, so the operator runs the order's corrections again with `npx medusa exec ./src/scripts/tax-corrections.ts -- --order <order number>`, which issues what is missing and nothing twice. A failure that never clears, such as more than the invoice has left, is the operator's to raise with the accountant.

## Medusa's own parts

- A cash order returned to origin: Medusa's return confirmation cancels the authorised payment and opens a new collection for the delivery charge, which a return does not give back, so Admin reads Not paid with that amount outstanding. Nobody will pay it, and the credit note already reverses it: leave it, and never use Mark as paid. The tests pin both collections, so a Medusa upgrade that changes this fails them.
- The operator's return to origin in Admin: Receive the parcel under Order operations, then Medusa's Receive items, then, for a prepaid order only, Refund the order's total. This said Create return with the reason "Returned to origin", which Admin keeps grey for a parcel that never was delivered (ADR 0192, "What comes back"). The return is received before the refund, so the note's reason is `rto`.

## The old tests

- Brought whole: `corrections.unit.spec.ts`, `credit-note.unit.spec.ts` and `register.unit.spec.ts` (the usage words name this store's command). `integration-tests/http/credit-note.spec.ts` comes with an account per order, the fake SES where the old read Mailpit, Razorpay's stand-in and the fake Shiprocket, and cases of the store's own: a piece received damaged, the failure line, the route's `?number=` and Order operations' list, a refund then a cancel in the invoice's month, and the corrections run again by the script.
- The waiting slice 67 cases run: the cancelled email (3), the refund email (3), the cancelled invoice's and the credit note's PDFs (3) and the shared document query.

## Consequences

- Every refund, return and cancellation leaves the tax documents saying what happened, and the register adds up to them.
- The in-memory locking module holds `tax:<order id>` and the series locks within one backend process; production needs Redis's locking provider (round 4), as ADRs 0140 and 0141 say.
- The accountant confirms before ordering opens: how a credit note lays a partial refund over pieces of different rates, how a cancelled invoice and a value-only note are reported, and one month's register.
