---
status: accepted
---

# Settle finishes what a crash left out of an order, and the jobs' schedules come back

On 23 December 2026 the payments were checked once more, with real backends killed in the middle of an order. The owner asked for every fault that was confirmed to be fixed. Three of them are here.

Medusa saves an order, and then writes four things side by side: the order's link to its cart, its link to the cart's payment, the cart's end, and the reservation of its pieces. The payment comes after. A backend that dies in between leaves some of the four and not the others. Once the cart's link is there, Medusa's own completion makes none of the rest again.

- **An order with no reservation.** Settle found the order, converted the attempt and let the hold go. The shop then sold the piece again. With the payment there too, as when Razorpay's event had waited in Redis, nobody was told: the follow-up job sent the confirmation. Create shipment stopped only after it had issued the invoice and booked the courier.
- **An order with one of its two links.** With the payment's link alone, settle couldn't make the order again ("Cannot create multiple links between 'order' and 'payment'"), Razorpay kept the money, and the guide's repair of a leftover copy didn't help. With the cart's link alone, the order showed no payment, and the guide's repair of that one had nothing to work on.
- **Both jobs stopped for good when Redis was emptied under a running backend.** Medusa keeps their schedules in Redis since ADR 0164 and writes them as it starts. `/health` went on answering.

The first two are Medusa's, and as old as the store. Each needs a backend that dies in a short moment. In a trial on that day the reservation came 13 ms after the link for one order at a time (the median of 25), and 1.8 seconds after it at the longest when seven orders at once wanted the same piece.

## Settle finishes the order

- One step, `finish-making-order`, runs first in settle, under the attempt's lock and the cart's. It finds the order that the attempt was making by either link, gives it the link it lacks, ends its cart, and reserves its pieces. Settle then finds an order that exists, as it does when Razorpay's event was first, and converts the attempt to it.
- An order is the attempt's when it names it. One that is cancelled, or that names another attempt, is left alone.
- **A line is reserved only when no reservation of it was ever made.** Medusa deletes a reservation once its piece ships, is cancelled or is edited, and keeps the row. So a line with no row at all, deleted ones counted, is one that the crash cut off. Whether one is missing is read again under the same locks that Medusa's own reservation takes, so two runs never reserve a piece twice.
- Each line is reserved by itself. A piece that has gone leaves the order's others kept for it. The attempt is converted all the same: the order exists, and it is the operator's to finish.
- A lock that stays held past its 5 seconds, or a database that fails, leaves the attempt as it is. The reconciler comes back to it within two minutes, and the hold keeps the pieces until its deadline.
- **A cash order that its cart doesn't know stays given up** (ADR 0138), and its copy is reported. Its shopper has read "We couldn't place your order, and you owe nothing."
- An order whose payment isn't recorded is still the operator's to repair. ADR 0164's reason stands: code that changes payment records by itself is the greater risk. This step changes none. The link lets the payment be found, by Razorpay's event, by the job or by Admin's Check status.

## A third kind of half-made order

- `no_reservation`: an order that stands with something left to send that isn't reserved, or not enough of it. The follow-up job reports it like the other two, from 10 minutes after the order, once an hour for 3 days. It is read from the order as it stands, so a reservation that somebody deletes in Admin is reported too.
- **Its confirmation and the operator's alert wait until its pieces are reserved.** The confirmation says "We've got your order" and when it arrives, which the store can't promise while somebody else may have the piece. Everything else of the order goes on: its payment is recorded, and a refund's email or a credit note goes.
- What its shopper reads meanwhile is the order's own page. It says "Order placed.", and that the details come soon (below). Once the operator has reserved the piece, the confirmation goes at the next run, within the order's 3 days. When the operator cancels the order instead, the cancelled email with the refund is the only one that comes.
- An order with no payment and no reservation is reported for its payment first. The guide has the operator look at its pieces before the repair ends.
- **Create shipment refuses such an order** before the phone confirmation, the invoice and the courier, and names the pieces. It goes by what Medusa's own fulfilment needs, so it refuses nothing that would have shipped. An order whose money doesn't add up either (ADR 0192) is refused for that first: the way out can be to cancel it, and then there is nothing to reserve.

## What the page says before the confirmation has gone

The order's page said "We've emailed the details to …" of every order, also in the 10 minutes before the job sends an email that a crash lost, and for as long as a piece isn't reserved. The owner chose the words on 23 December 2026.

- **"We'll email the details to asha@example.com soon."** An order that is two minutes old and whose confirmation hasn't gone says so, for as long as the job sends it: 3 days. The answer is Medusa's own row of the email, read as the page opens. An order's confirmation goes seconds after it, so a normal order never shows this, and its page asks nothing more in its first two minutes.
- One that no confirmation comes for says "Order placed." alone: its notifications are off, it was made in Admin, or its 3 days are over.
- Only the page that a shopper reaches from the checkout and from Your orders says any of this. The view has a field for it, `confirmation`, which the route adds.

## The jobs' schedules

- Every 30 seconds the backend asks Redis whether the store's two jobs are still scheduled, and schedules the ones that aren't, by the call that Medusa itself makes as it starts. `medusa start` begins it, beside Sentry (`instrumentation.ts`). A script has no jobs, and does none of it.
- It tells the operator, as `redis_emptied`. The jobs are back by then. But Redis is only ever emptied by hand or with a lost volume, and that is worth knowing.
- The same timer tells the operator of a job that has ended no run for 15 minutes, whatever stopped it (ADR 0211).
- A schedule's next run has one id in Redis, whoever writes it, so two backends that both write it make one run. Each job has its own lock besides.
- **The events that waited in Redis are gone**, and the follow-up job does what they would have done, as ADR 0164 meant it to: an order's emails, its credit notes and cancelled invoices, its cash. The reconciler finishes a payment whose delivery from Razorpay was waiting. That needs both jobs, which is why this fault mattered. Two things have nothing to make up for them: the credit note of an order made in Admin, for which the guide has the operator run `tax-corrections`, and the shipped email of a parcel that the operator had just marked as shipped. An edit of a piece shows in the shop within the hour (ADR 0051). Medusa's own clearing of its old workflow rows, every half hour, starts again at the next restart.

## Tests

- `half-made-order.spec.ts`: each state on the booted backend, put back from a whole order to the rows that a killed backend left. They failed first. `unreserved.unit.spec.ts` and `follow-ups-unreserved.unit.spec.ts` have the edges.
- `events-and-locks.spec.ts` empties Redis under a scheduled job, and `backend-killed.spec.ts` under a real second backend.
- The guide's steps were tried from its own text, its statements in Postgres and its presses through Admin's routes: an order with no payment and no reservation, one whose piece is gone, sent without it, and a copy linked to the bag's payment.
- `follow-ups.spec.ts` has the page's words, before the job's run and after it, beside an ordinary order and one that gets no email.
- No old case changes.

## Considered options

- Medusa's completion run again. Rejected: it answers the order it finds, and reserves nothing.
- Refund the payment when the order has no reservation. Rejected: the order exists, the piece is nearly always still there, and the shopper would lose it for the store's own fault.
- All of an order's pieces reserved or none, as Medusa does it. Rejected: one piece that has gone would let the shop sell the others too.
- Each schedule written again every few minutes, without asking first. Rejected: a write in the same moment as a run is due takes that run away.
- Only a report that no job had run for too long. Rejected: the operator would have to restart the backend for something that it can do itself.
- The guide's SQL for an order with one link. Rejected for the order that settle can finish: an order that was paid for would wait for the operator. The guide keeps one statement for the copy that is left when another attempt made it.

## Consequences

- Settle makes five short reads more for each payment, and none of Razorpay.
- An order in cash that was cut off after its cart knew it stands, as before, though its shopper read that it wasn't placed. The phone call before its parcel tells them.
- The names under which Medusa keeps a schedule in Redis are read in one place, `src/lib/job-schedules.ts`. If an upgrade changes them, the case in `events-and-locks.spec.ts` fails.
- This adds to ADR 0164, whose half-made orders were two, and to ADR 0168's "Telling of a half-made order".
- No package is added, and no migration.
