---
status: accepted
---

# A refund that the bank failed waits for the operator, and an order's refunds go at normal speed

## A refund that the bank failed

Razorpay can take a refund and fail it days later, when the shopper's bank sends it back. The follow-up job sent such a refund again by itself (ADR 0191). Whether one that reads failed can still arrive is for Razorpay to say, and nobody can take a second one back. So on 25 December 2026 the owner decided that it waits for the operator's press.

- **Nothing sends it but a press.** Not the job, not Create shipment and not Cancel order, on an order that stands or a cancelled one. One that Razorpay **refused** is another matter: nothing went, so the job goes on trying to give back what a cancelled order kept.
- **It holds nothing else back.** The rest of a cancelled order's money goes beside it, by Cancel order or by the job.
- **The operator is told once a day**, as `refund_failed`: at the first look that finds it failed, and then for as long as the job looks at it, which is 30 days from the refund. The email says what of it is still to go. A press of Send it again tells nothing, since the operator is there. When it was last told is in Redis under the refund's id, so a Redis that was emptied costs a report too early.
- **Order operations shows it with a "Send it again" button.** Admin's own Refund is off once a payment was refunded in full, as every cancelled order's is, so there it is the one way. The panel goes by what Razorpay says at that moment, so it can show a refund before the job has looked.
- **It is the same refund.** The order's books, its credit note and its email stay as they are, and the shopper gets no second email. An edit or a return that is open doesn't hold it up, since nothing is written on the order.
- **What went back from Razorpay's dashboard counts.** A refund of its amount is taken in its place, and then nothing is told and nothing is left to press. A part of it leaves the rest, and the press sends that. A larger amount may have been for it too, and only the operator knows, so the panel and the email name that amount.

### The press

`POST /admin/orders/:id/refunds/:refund_id/send-again` runs under the lock of the order's refunds, and looks at Razorpay's list first, as every press does (`pressSendAgain`, `lib/order-refunds.ts`).

- One that went meanwhile, by another tab, by an earlier press whose answer was lost or from the dashboard, is sent no second time, and the operator reads so.
- While Razorpay holds a refund of the payment that no press was answered about, the first press sends nothing and names it, and the next one sends. That is ADR 0191's rule for Refund. All of a cancelled order's money goes back, so there it isn't asked.
- It goes under the refund's receipt with the number of the try, which Razorpay takes once. After no answer the operator reads that nobody knows yet. The job then looks at its next run, and tells them if it didn't go.
- What went of it before and stands is counted, and never taken for this press. So when the dashboard gave a part, the press sent the rest, and the bank then fails that part, the next press sends the part.
- The answer is that it was sent, so a press of Refund for the same amount afterwards is another refund, and isn't asked about. After an answer in words it is (ADR 0198).

A press of Refund for its amount still sends it, and says in words that it sent no other. It is what an operator does who reads of the failure in Razorpay's dashboard.

### One that failed before the store had heard of it

Razorpay's answer to a refund can be lost, and Razorpay can fail that refund before the store looks again. Nothing of the store's says then that Razorpay ever took it: its row waits, or Medusa has hidden it. Every look reads Razorpay's own list first, and that list tells the three apart.

- **It has the refund as failed.** The look writes it down as taken, as if the answer had come: on the order's books, with its credit note and its email (`failedUnheard`, `lib/refund-work.ts`). From there on it is like any other here: told, shown with Send it again, and sent by a press alone. What the dashboard gave of it counts.
- **It has the refund standing.** The look writes it down, and it is never sent twice (ADR 0191).
- **It has none.** The refund never got there, so the job sends a cancelled order's, and tells of one that was pressed on an order that stands (ADR 0191).

Medusa hides the refund that Cancel order asked for, also when Razorpay took it and failed it at once. So of a cancelled order a hidden one counts, the last first, for as long as the payment has room for it. A later one that was asked for in the last ten minutes, and that Razorpay's list doesn't have, can still show up there, so its room is left to it. On an order that stands a hidden one stays out of the books: the operator read that nothing went.

The provider sends nothing under the receipt of a refund that the payment's data has as failed. It is asked only so that Medusa writes that refund down, and the press goes past it.

- `refunds.spec.ts` has it on the booted backend: asked for by Cancel order, by the job and by a press, on an order that stands and on a cancelled one, beside the rest of the money and a part from the dashboard, and beside a refund that never reached Razorpay, which the job sends. The unit cases of `failedUnheard` and of the provider have the edges. No old case changed.
- Tried in Razorpay's Test Mode on 26 December 2026, with the answers cut on their way to the store and the list saying of two refunds that they failed. The job told of ₹3 of an order that stands and of all of a cancelled one, and sent neither. The refund of another cancelled order, which had never reached Razorpay, went by itself. Send it again then sent the ₹3, under the receipt with `_2`.
- Rejected: its row waits until the press. The money would read as still owed, so the job's sending, Refund and the order's page would each have to know better.

### Tests

- `refunds.spec.ts` has it on the booted backend: told once a day and sent by nobody; sent once by the button, on an order that stands and on a cancelled one; the rest of a cancelled order beside it; the dashboard's refund of the same amount, of a part, of a part that fails later, and of more; no answer, a refusal, two presses in one second, and an edit that is open.
- `money-together.spec.ts` has Create shipment, which sends it no more.
- The browser's `order-operations.spec.ts` cancels an order paid online whose refund the bank fails, finds Admin's Refund off, and presses the button.
- `refund-work.unit.spec.ts` has the rule (`failedRefunds`), and the widget's unit cases its words.
- Old cases that change, all of them about the job's own sending: seven of `refunds.spec.ts` ("is told with its order …", "is looked at in the job's next run …", "goes once when the job sends it again and hears nothing …", "is left to the operator's own press …", "holds back nothing when the operator gave it back …", "isn't at its end when the dashboard gave a part of it …" and "of a cancelled order is sent again too …"), and "stops the parcel, is written on the order once …" of `money-together.spec.ts`.
- Razorpay's Test Mode can't have a bank fail a refund. Tried there on 26 December 2026 with a refund of ₹3 that Razorpay's own list named as failed only on its way to the store. The job told of it at its next run and sent nothing. The button in Admin then sent ₹3, and Razorpay held a second refund, under the receipt with `_2`. The same on that order once it was cancelled, with a third.

### Considered options

- The job goes on sending it, and tells. Rejected: above.
- Admin's Refund alone. Rejected: Medusa turns it off where it is needed most.
- A question before the button sends, as the gate of ADR 0198 asks. Rejected: the button is on one refund that failed, and names what is still to go, so it can't be a slip about another amount.
- Razorpay's `refund.failed` event. Not yet: it needs a setting in Razorpay's dashboard, and one that is lost would need the job all the same. The job's look finds one within the hour in the refund's first three days, and within a day after them.

## The speed of a refund

Razorpay sends a refund at one of two speeds. `normal` takes the banks' 5 to 7 working days, and has no fee of its own. `optimum` is there at once where the shopper's bank can, for a second fee (ADR 0195), and takes as long as `normal` where it can't. Until now every refund asked for `optimum`. On 25 December 2026 the owner decided which one needs it.

- **A payment that made no order goes back at `optimum`**, as before. Its shopper paid, has nothing for it, and may want to pay for the same pieces now (ADR 0195). The refund is the attempt's own (ADR 0138), also when the operator makes it again with `refund-attempt`.
- **So does one that Medusa gives back because its order couldn't be made.** Medusa asks for that refund itself, through the same call as an order's, whether the shopper's confirm or Razorpay's event was making the order.
- **Every refund of an order goes at `normal`**: from Admin's Refund, from Cancel order, after a return, and one that is sent again. Nobody needs the haste that the store would pay for.
- **`normal` is what a refund gets when nothing is said** (`refundOnce`, `modules/razorpay/payments.ts`). So a new way to refund an order costs no fee by accident, and whoever gives back a payment that made no order asks for `optimum` by name.
- **How Medusa's own is told from an order's.** Medusa gives the provider the payment's data, the amount and the refund's id. The refund's row is written by then, with a note that Medusa's workflow puts on this kind alone. So the provider reads the row, once for each refund, before it asks Razorpay.
- A refund that Razorpay holds already under its receipt is taken as it is, at the speed it was made with.
- **An order's two emails about a refund say "within 5 to 7 working days"** and no longer "often sooner": the one of a refund, and the one of a cancelled order. The email of a payment that made no order keeps "often sooner".

### Tests

- `refund-speed.spec.ts`, on the booted backend: an order's refund from Refund, sent again, after a return and from Cancel order, and Medusa's own by the shopper's confirm and by Razorpay's event. Each failed first. An upgrade that changes Medusa's note fails the last two.
- `service.unit.spec.ts` has the speed by the row's note.
- Tried on 25 December 2026 in Razorpay's Test Mode, and read back from Razorpay. A Refund and a Cancel order of an order that was paid had asked for `normal`. A payment whose bag had changed, and one whose order the database refused, had asked for `optimum`. Test Mode sent all of them at normal speed, so an instant one was not seen.
- Admin's Refund on a payment that made no order answers 404, as Medusa's own does, so no such refund goes at `normal`.
- Old cases that change: the two that had a refund of an order at `optimum` (`service.unit.spec.ts` and `razorpay.spec.ts`), the snapshots of the two emails, and the sentence that `credit-note.spec.ts` quotes.

### Considered options

- `optimum` for a cancelled order too. Rejected: the owner chose `normal` for every refund of an order.
- Ask whether the payment's collection has an order, in place of the note. Rejected: the provider lives in Medusa's payment module, which knows no orders, and an order takes over the payments of an earlier try of its bag (ADR 0168).
- Leave Medusa's own refund at `normal`. Rejected: its shopper is the one that the speed is for.

### Consequences

- An order's refund reaches the shopper days later than it could have. The page and the emails promised 5 to 7 working days before, and still do.
- An operator who writes Medusa's very note on a refund gets `optimum` for it. It costs the store the fee of that one.
- This narrows ADR 0138's speed to payments that made no order, and adds an order's to ADR 0195's "The speed of a payment that goes back".
- No package is added, and no migration.
