---
status: accepted
---

# What the follow-up job leaves alone, and the two times it needs

ADR 0164 decided that a job does an order's follow-ups when their event was lost or its tries ran out. Building it (Issue 358) met questions that record doesn't answer. The owner answered three on 22 December 2026. The rest was settled as the job was built, and is here so that nobody has to work it out again.

## The owner's three

- **An order cancelled before its confirmation went** gets neither the confirmation nor the operator's alert from the job. "We've got your order" would come after the order's end. Its cancelled email is still owed.
- **A payment that couldn't become an order** has its email owed for 3 days from the moment Razorpay took the refund. Nothing said when that was: the attempt can be 3 days older than its refund, and the reconciler moves `updated_at` at each visit. So the attempt has a new column, `refund_taken_at`, written with Razorpay's answer. A refund from before the column has none, and the job leaves it alone.
- **A half-made order that the operator has cancelled** is no longer reported.

## When the job tries again

- An email that failed is tried once an hour, so the job has to know when it last tried. Medusa's row can't say: its `updated_at` doesn't always move, and an email that fails before its send, such as one of an order that can't be read, has no row at all. It would be tried and reported every five minutes.
- The attempt has a second new column, `follow_up_failed_at`: when the job last failed at an email of that order, or of that refund. The reconciler keeps its visits the same way, in `last_reconciled_at`. The rule stays one function of the rows and the clock.
- An email that another run is sending is no failure. It is left to that run, and looked at again five minutes later.

## What it sends, and what it never looks at

- It asks a subscriber's function for the one email that is owed. A new order's function sends two and a refund's sends one for each refund of the payment, and an email beside the owed one may have hours to wait.
- `marked_shipped_by` on the fulfilment tells who shipped a parcel. Admin writes the operator's id there and a courier's scan writes nothing. ADR 0164 says that the scan is on the shipment, but a scan that comes after the operator's own mark is kept there too.
- Some orders owe an email to nobody, and the email's function says so with a warning. The rule leaves them out, or the log would fill every five minutes: notifications off, no account, no payment recorded yet, no inbox set for the alert, and a parcel with no tracking page.
- A cancelled order gets its cancelled email and nothing else. That email tells of its refunds.

## Beside the reconciler

- Medusa's default runs every scheduled job of the store one after the other. With Amazon away an email takes about 35 seconds, and a few of them would hold up the job that finishes late payments. So two scheduled jobs run side by side (`jobWorkerOptions.concurrency: 2`). Each has a lock of its own against itself.
- A run goes on to no other order after 15 seconds, and the next run takes the rest. A release gives the backend a minute to stop, and Medusa waits for a job that is running.

## Considered options

- The clock alone for the hour between tries: a failed email is due at the runs 3, 4, 5 hours after its order. It needs no column. Rejected: a run that a release or a held lock skips costs the email an hour, and an order made just before an outage of 15 minutes would wait that long for its confirmation.
- The last tries in Redis. Rejected: the rule would no longer read rows alone, and a restore empties Redis (ADR 0149).
- The refund's time from the row of its email, or from `updated_at`. Rejected: an email that was never sent has no row, and `updated_at` is above.

## Consequences

- The migration only adds the two columns, both empty. The release before runs on the new database.
- The hour belongs to the order, not to each of its emails. An email that becomes due after another one failed is still sent on time.
- The event's own tries don't look at the order's status. An order cancelled in the 2 hours while its confirmation is being tried again can still get it.
- An email that failed for hours can say a little late what it says: a parcel may be at the door when its shipped email comes.
- This replaces ADR 0164's line on the scan. The rest of that record stands.
