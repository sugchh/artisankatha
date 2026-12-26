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
- The answer is that it was sent, so a press of Refund for the same amount afterwards is another refund, and isn't asked about. After an answer in words it is (ADR 0198).

A press of Refund for its amount still sends it, and says in words that it sent no other. It is what an operator does who reads of the failure in Razorpay's dashboard.

### Tests

- `refunds.spec.ts` has it on the booted backend: told once a day and sent by nobody; sent once by the button, on an order that stands and on a cancelled one; the rest of a cancelled order beside it; the dashboard's refund of the same amount, of a part and of more; no answer, a refusal, two presses in one second, and an edit that is open.
- `money-together.spec.ts` has Create shipment, which sends it no more.
- The browser's `order-operations.spec.ts` cancels an order paid online whose refund the bank fails, finds Admin's Refund off, and presses the button.
- `refund-work.unit.spec.ts` has the rule (`failedRefunds`), and the widget's unit cases its words.
- Old cases that change, all of them about the job's own sending: seven of `refunds.spec.ts` ("is told with its order …", "is looked at in the job's next run …", "goes once when the job sends it again and hears nothing …", "is left to the operator's own press …", "holds back nothing when the operator gave it back …", "isn't at its end when the dashboard gave a part of it …" and "of a cancelled order is sent again too …"), and "stops the parcel, is written on the order once …" of `money-together.spec.ts`.
- Razorpay's Test Mode can't have a bank fail a refund. Tried there on 26 December 2026 with a refund of ₹3 that Razorpay's own list named as failed only on its way to the store. The job told of it at its next run and sent nothing. The button in Admin then sent ₹3, and Razorpay held a second refund, under the receipt with `_2`. The same on that order once it was cancelled, with a third.

### Considered

- The job goes on sending it, and tells. Rejected: above.
- Admin's Refund alone. Rejected: Medusa turns it off where it is needed most.
- A question before the button sends, as the gate of ADR 0198 asks. Rejected: the button is on one refund that failed, and names what is still to go, so it can't be a slip about another amount.
- Razorpay's `refund.failed` event. Not yet: it needs a setting in Razorpay's dashboard, and one that is lost would need the job all the same. The job's look finds one within the hour in the refund's first three days, and within a day after them.
