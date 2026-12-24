---
status: accepted
---

# What the follow-up job leaves alone, and the two times it needs

ADR 0164 decided that a job does an order's follow-ups when their event was lost or its tries ran out. Building it (Issue 358) met questions that record doesn't answer. The owner answered four on 22 December 2026. The rest was settled as the job was built, and is here so that nobody has to work it out again.

## The owner's four

- **An order cancelled before its confirmation went** gets neither the confirmation nor the operator's alert from the job. "We've got your order" would come after the order's end. Its cancelled email is still owed.
- **A payment that couldn't become an order** has its email owed for 3 days from the moment Razorpay took the refund. Nothing said when that was: the attempt can be 3 days older than its refund, and the reconciler moves `updated_at` at each visit. So the attempt has a new column, `refund_taken_at`, written with Razorpay's answer. A refund from before the column has none, and the job leaves it alone.
- **A half-made order that the operator has cancelled** is no longer reported.
- **A parcel that has been delivered** gets no shipped email from the job, whether the email was lost or failed. "On its way" would only confuse a shopper who has the parcel. It goes by the parcel's own delivery, so another parcel of the order that is still on its way keeps its email. The event's own tries stay as they are.

## When the job tries again

- An email that failed is tried once an hour, so the job has to know when it last tried. Medusa's row can't say: its `updated_at` doesn't always move, and an email that fails before its send, such as one of an order that can't be read, has no row at all. It would be tried and reported every five minutes.
- The attempt has a second new column, `follow_up_failed_at`: when the job last failed at something of that order, or at the email of that refund. The reconciler keeps its visits the same way, in `last_reconciled_at`. The rule stays one function of the rows and the clock.
- The hour is 58 minutes in the rule. A run can start a moment sooner after its five minutes than the one before it, and would otherwise leave what failed to the next.
- An email that fails before it has a row, such as one of an order that can't be read, is due 10 minutes on, like one that nothing announced. The job reports it at once, while the event may have tries left for 2 hours. Issue 358 says both that a follow-up reports on its last try alone and that what no event bus runs, the job included, reports at once. The second line wins here: such a failure is a fault of the store, not of Amazon, and the operator should hear of it. The two leave no trace that would tell them apart.
- An email that another run is sending is no failure. It is left to that run, and looked at again five minutes later. So are an order's cash and its tax documents while another run has them in hand. The job waits a second for their locks, not the minute that an event waits.

## What it sends, and what it never looks at

- It asks a subscriber's function for the one email that is owed. A new order's function sends two and a refund's sends one for each refund of the payment, and an email beside the owed one may have hours to wait.
- `marked_shipped_by` on the fulfilment tells who shipped a parcel. Admin writes the operator's id there and a courier's scan writes nothing. ADR 0164 says that the scan is on the shipment, but a scan that comes after the operator's own mark is kept there too.
- Some orders owe an email to nobody, and the email's function says so with a warning. The rule leaves them out, or the log would fill every five minutes: notifications off, no account, no payment recorded yet, no inbox set for the alert, and a parcel with no tracking page.
- A cancelled order gets its cancelled email and nothing else. That email tells of its refunds.

## Credit notes and cash

- The job reads what is missing before it does anything: the corrections' own rule over the order's tax documents, and the capture's own rule over its payment and its transactions. An order that lacks nothing is never touched. Asking each function every hour whether something is missing would have cost reads and a lock for each order.
- What is missing is looked for from its own time, 3 hours to 3 days after: the refund, the return, the cancellation or the delivery. An order with two refunds has two times.
- **A return received in part** has no `received_at` in Medusa. Its last change stands in for it, as the corrections already read it (ADR 0144).
- **An invoice with nothing left to take back**, as when an order is refunded in full and then cancelled, never gets the cancellation's credit note. The rule asks how much is left, or the job would come back to that order at every run.
- **A correction that can never succeed**, such as a refund of more than the invoice has left, is tried and reported every hour until its 3 days end. The operator can't tell the store to stop, and Sentry emails once while the issue stays open. A gap in the GST register is worth the noise.
- **Cash counts as recorded** once the payment is captured and the order has the transaction. Medusa writes them one after the other, and a backend that dies in between leaves a payment that reads captured on an order that reads unpaid. Admin has no button for that one, and the job finishes it. After 3 days the operator does, with the script `finish-capture`.
- **A payment that a return cancelled** still counts as owed. When a piece comes back before the cash was recorded, Medusa cancels the payment of the whole order, which nobody captured, and asks for the pieces that stayed in a new one. The courier has the cash of a delivered parcel all the same. No capture of a cancelled payment succeeds, so the job reports it each hour, until the operator marks the rest as paid. Without that, the reports would have stopped with the return, as if someone had put it right. A parcel that comes back to origin has its payment cancelled the same way, and is never delivered, so nothing is asked of it. Once the rest is marked as paid, the order's page and emails go on showing what the courier collected: ₹2,998, where they added the two payments and read ₹4,497 (the owner said yes on 23 December 2026). The two are for the same money, so the larger counts. A payment that an edit in Admin cancelled before the parcel was booked was never asked of anyone, so the new one alone counts.
- An order's cash is recorded before its tax documents are corrected. What a return asks of them depends on whether the order was paid.
- An order made in Admin names no payment attempt, so the job follows none of it (ADR 0164). Its events do its credit notes, and `tax-corrections` does what they miss. That leaves a gap: when the backend dies between such an order's refund, cancellation or return and the event, nobody hears that its credit note is missing. The guide says to run the script for one after a crash.

## A payment online that its order doesn't record

Medusa captures a payment online and writes the order's transaction a few writes later. A backend that dies in between leaves an order that Admin shows as Captured beside its whole amount outstanding. A return of it is then reckoned wrongly: Admin asks the shopper for the delivery's ₹99, where the store owes them the piece's price.

This record first said that no run looks for such an order. It was thought as rare as the moment between those two writes. But a backend that dies just before them leaves an order with no payment, and Razorpay's `order.paid`, which now waits in Redis, runs after the restart. Medusa then adds the captured payment and no transaction (2.23.1), since the store's provider answers `authorized` to that event (ADR 0103). In a trial on 22 December 2026 all 10 orders with no payment whose event ran after the restart ended so. The job reports an order with no payment as half made. With one it took the order for whole, and nobody was told.

On the same day the owner decided that the job records such a payment itself.

- It does so by `finish-capture`'s own function, under the same lock. It writes the one line that the order lacks, for a capture that Medusa holds and Razorpay has confirmed. It creates, captures and refunds nothing, and asks Razorpay for nothing. So it isn't the risk that ADR 0164 names, of code that changes payment records by itself, and it does no more than the job already did for cash. An order with no payment at all is still the operator's to repair.
- It starts 10 minutes after the payment's own capture. No event tries this one, so it waits only until whoever took the payment has finished writing. Cash keeps its 3 hours, since its event may still be trying it (ADR 0164).
- It goes on until 3 days after the capture. The job reads the orders of the last 3 days, so a payment that comes to an older order, as after a backend that was away for days, is the operator's, with the same script.
- A cancelled order is left alone, though Admin goes on showing its amount as outstanding: recording the payment would turn its collection from cancelled to completed. Cancelling doesn't always send back what was paid. Medusa cancels the order whether or not Razorpay takes the refund, and Razorpay's event can add the payment after the cancellation. The job's look at refunds gives back what such an order kept (ADR 0191). Also left alone are an order made in Admin, one that its payment attempt doesn't name, and a payment captured in part, to which Medusa gives no time of capture. A payment that was refunded meanwhile is recorded, once, and nothing is refunded again.
- One that fails is reported as `capture_not_recorded`, once an hour. `cod_capture_failed` says that a courier holds the cash, which isn't true of it. One failure no try gets past: a payment that Medusa cancelled after its capture, as it does when Admin's Check status fails at the transaction. Razorpay has that money all the same, so the operator hears of it. Medusa also cancels a payment when its order's making fails after the capture, and asks Razorpay to refund it. So the operator first checks in Razorpay that the payment wasn't refunded, and only then empties its `canceled_at`. The next try records it.
- **A payment that another attempt took never paid for the order.** It is left from a making of the same bag that failed just after the capture, and the order that the shopper pays for next takes it over with the bag's payment collection. So it asks for no credit note and no refund email, the cancelled email leaves its refund out, it isn't recorded, and an order with no other payment is half made. Nor does it say how the order was paid, and neither its amount nor its refund is in what the order's page, its emails and Admin's Order operations show (the owner said yes to both on 23 December 2026). An order in cash after it is cash on delivery, so Create shipment wants the phone confirmation and the courier collects the whole amount. Until then that parcel was booked as Prepaid, and the courier collected nothing. An order of ₹1,598 after it reads ₹1,598, in cash or online, where it read ₹3,196. A half-made order that holds no other payment shows its own total and no refund, and still reads as paid online, so that its page opens.
- **The attempt tells whose payment it is.** The order names the attempt that made it, and a payment now keeps in its `data` the one that took it. No order is made with another attempt's payment (ADR 0137). What became of the money doesn't tell. Medusa asks Razorpay to refund such a payment, and when Razorpay refuses, the reconciler gives it back a few minutes later: the cart's order is another attempt's. It writes that on the first attempt alone, and the order never hears of it. If Razorpay refuses again, `refund_failed` names that attempt. So the job no longer reports the payment as `capture_not_recorded`: nothing on the order is wrong.
- **`canceled_at` doesn't tell it either**, tried on 2.23.1. Medusa also cancels a payment of an order that stands, and a crash can leave one cancelled that the next try then makes the order with. A making that fails before Medusa has the payment's answer never cancels it, and the payment goes over to the order all the same once the shopper changes the bag.
- **A payment refunded before its order was made never paid for it either**, whoever took it. When the backend dies between that refund and the new session, Razorpay's event makes the order with the refunded payment, for the same attempt. A payment that names no attempt counts unless it was refunded so: one that Admin marked as paid, or one from before this release.
- Any capture among the order's transactions counts as the payment's own. After a return received too early, the ₹99 that Admin asks for hides the missing payment once it is marked as paid: the job goes quiet, and `finish-capture` refuses. The guide says to receive no return before.

## Telling of a half-made order

- One that its attempt doesn't name is a leftover copy, whatever else it lacks. One that it names, with no payment, is an order to finish. The report says which, and names the order that the attempt names.
- Create shipment refuses an order that no payment paid for. Its page goes by a payment that another attempt took, and so did its parcel, which left as Prepaid with nothing for the courier to collect. The script `issue-invoice` still writes such an order's invoice as paid online, so the operator repairs the order first.
- The reports end 3 days after the order, repaired or not, so there are 72 at most. The job looks 3 days back from everything else too. Whoever misses the first email sees an issue that has gone quiet, so the guide says to open the order before the issue is resolved.
- When each was last reported is kept in Redis, under the order's own id. Nothing is written on the order. Its attempt can't keep the time: a copy shares its attempt with the order made after it, whose emails would wait for the copy's hour. A third column would have to serve two copies of one attempt, and an order whose attempt is gone would have none.
- The last tries of an email aren't kept in Redis, for the reasons under "Considered options". They weigh less here. A restore that empties it costs one report too early, and sends nobody anything.
- The operator's steps for both are in `deploy/README.md`. They were tried on the rows that a backend leaves which stops at each of the two places.

## Beside the reconciler

- Medusa's default runs every scheduled job of the store one after the other. With Amazon away an email takes about 35 seconds, and a few of them would hold up the job that finishes late payments. So two scheduled jobs run side by side (`jobWorkerOptions.concurrency: 2`). Each has a lock of its own against itself.
- A run goes on to no other order after 15 seconds, and the next run takes the rest. A release gives the backend a minute to stop, and Medusa waits for a job that is running.
- Each run starts with what never failed, then takes what failed the longest ago, then the oldest. While Amazon doesn't answer, a run gets through one order. By age alone, the same twelve orders would take every turn, and a thirteenth would never have one.
- An order's cash and tax documents go beside its emails, not after them, so that the last order of a run still ends within that minute. When the numbers of the credit notes stay locked for the whole wait of 30 seconds, the order's other notes aren't tried in that run.

## Considered options

- The clock alone for the hour between tries: a failed email is due at the runs 3, 4, 5 hours after its order. It needs no column. Rejected: a run that a release or a held lock skips costs the email an hour, and an order made just before an outage of 15 minutes would wait that long for its confirmation.
- The last tries in Redis. Rejected: the rule would no longer read rows alone, and a restore empties Redis (ADR 0149).
- A report of a payment online that its order doesn't record, and no more. Rejected: the operator would run a script on the server for something that has one right answer.
- An answer of `captured` to Razorpay's event, so that Medusa writes the transaction too. Rejected: Medusa would take the payment before the store's checks (ADR 0103), and a crash between the payment and its transaction would leave the same order.
- The refund's time from the row of its email, or from `updated_at`. Rejected: an email that was never sent has no row, and `updated_at` is above.

## Consequences

- One order with no payment recorded keeps its shopper's whole Your orders page from opening, since the page can't say how it was paid. That was so before. It is the reason to repair one soon.
- An event's own try that finds the cash or the documents in another run's hands no longer reports it on its last try. The job comes back to them.
- An event that failed for good can stay in Redis for longer than the week that ADR 0164 gives it. BullMQ, which keeps the events, clears old failures only when another event fails, so the last one stays until then. A key that is gone also stays in Redis's file on disk until Redis rewrites the file, by default from 64 MB on. For a delivery from Razorpay that is a buyer's email and phone and, for a payment by UPI, their UPI id, which the store writes nowhere else. It is left so: Redis has a password and no port outside, it isn't in the backup, and Postgres on the same server holds the same buyers' emails and phones. No key's name holds an email or a phone (ADR 0167).
- Two events that nothing hears pass through Redis too, for as long as their request takes, and stay in that file the same way. A sign-up code's has the shopper's email, never the code. That of Admin's own forgotten password has the operator's email and a token that sets a new password for 15 minutes.
- A database error is still logged whole on the server, the values of its query included, since Medusa's event bus writes what a subscriber throws. ADR 0144 accepted that for the one try there was, and now each of the 8 writes it. Sentry's copy is scrubbed.
- The migration only adds the two columns, both empty. The release before runs on the new database.
- The hour belongs to the order, not to each of its emails. An email that becomes due after another one failed is still sent on time.
- The event's own tries don't look at the order's status. An order cancelled in the 2 hours while its confirmation is being tried again can still get it.
- An email that failed for hours can say a little late what it says. A shipped email can still come after its parcel in two ways: from the event's own tries, for about 2 hours after the scan, and from the job while the store hasn't heard of the delivery.
- ADR 0164 says that the server runs the events a script emits. It does only when the script waits until they are in Redis. Medusa answers a workflow's caller before that, and `medusa exec` ends the process as soon as the script returns. `refund-attempt` lost its event that way in all 22 runs of a trial, which left the shopper's email to the job, 10 to 15 minutes after the refund. The script now waits. `issue-invoice` and `finish-capture` don't, and what they emit last can be lost the same way. Nothing listens to it today. A subscriber added for either comes with the same wait in the script.
- This replaces ADR 0164's lines on the scan, on the week and on a script's events. The rest of that record stands.
