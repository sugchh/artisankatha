---
status: accepted
---

# No money of an online payment stays where nobody looks, and a start works the tax out afresh

On 23 December 2026 several agents followed every way an online payment can go, on the fakes, on the real Razorpay in test mode and with a backend that is killed. The owner asked that every payment bug they confirmed gets fixed. This record holds the ones of a payment attempt (ADRs 0137 and 0138): how it starts, settles and ends. All were on `main`.

The rule they broke: Razorpay holds money only for an order that stands, or is giving it back, or the operator has been told.

## A bag that was changed and put back

- Medusa deletes a cart's payment sessions whenever its total changes, and never makes one again. The attempt lived on. Pay compared the contents alone, so it answered the old attempt, and the shopper paid its Razorpay order. Settle read "no session" as "no other session", and Medusa refused the order each time: money taken, no order, no refund.
- Pay now answers an attempt only while the cart holds that attempt's own payment session and no other. Otherwise it starts a new one, and the old one ends as `superseded`. Settle and the check before an order go by the same function, `holdsSessionOf`.
- A payment that comes to an attempt whose session is gone goes back at once: "Your bag changed while you paid". That is true, though the bag may read as before. When the bag was ordered in cash meanwhile, the reason is that instead (ADR 0205). An attempt that this had left `settling` goes back at the job's next visit.
- Which changes take the session, tried on Medusa 2.23.1: a piece added or taken out, another number of a piece, a promotion, and a price the operator moved once the bag changes next. A new address or delivery keeps it while the total stays, and so does delivery chosen again, which each press of Pay does. Then the contents decide, as before.
- Cash moves no money, so a cash attempt with no session is left to Medusa's own refusal, as before.

## A payment that is only authorized

Whether Razorpay captures a payment by itself is a setting of its account. One that it only authorized made an order that read as paid. Nothing captured it, Razorpay's later capture wasn't heard, the parcel left as Prepaid, and a cancellation gave nothing back.

- Settle captures such a payment itself, after its checks and before it makes the order. A capture that Razorpay refuses makes no order: it is reported as `settle_failed` and tried at each visit. A capture whose answer was lost, or that Razorpay made by itself meanwhile, is found by reading the payment again.
- Razorpay's `payment.authorized` no longer goes to Medusa, which would make the order with the payment as it stands. The store settles that attempt itself. `payment.captured` and `order.paid` still go to both.
- Medusa's own completion route still makes an order with an authorized payment: a case from `main` holds it to that, and the storefront never calls it. Settle then takes the money through Medusa's capture workflow and records it on the order. The attempt names the order at once, and is `converted` only once the money is the store's. While it isn't, `payment_not_captured` names the order.
- Razorpay refunds no payment that is only authorized (seen on the real one). Left alone, it goes back after some days, or is captured first by a setting of the account. So one that the store can't honour is captured and refunded in one go, and the shopper has the money within the usual days.

## The making fails after the money was taken

- Medusa then undoes the order and asks Razorpay to refund. The attempt never heard: it stayed `settling` for ever, the page said "confirming", and no email went.
- Settle now looks whether the payment went back, also when Medusa never got Razorpay's answer to that refund. If it did, the attempt takes that refund for its own: `refund_pending`, the usual email, and `refunded` once Razorpay has made it. Whoever made the refund, Medusa or the operator in Razorpay's dashboard, the store never makes a second: a refund is asked only for what is left of a payment.
- When Medusa makes the order from Razorpay's event, its failure is said nowhere. Settle reports it as `settle_failed` when it finds the refund.
- The reason is a new one, `order_not_made`, with words of its own: the shopper's bag didn't change, and their piece wasn't gone.

## When an attempt's time is over

- Its 72 hours count from the deadline it was made with, whatever its status (ADR 0210 has where a try leaves the deadline). A late payment takes its pieces again and moves the deadline ten minutes ahead at each visit, and the 72 hours moved with it. So a payment that couldn't make its order was tried every hour without end, and held the piece for ten minutes of each.
- Once they are over, the attempt gets one last look at Razorpay, whatever its status. Until now one that was `active` or `settling` by then was never visited again.
  - Money that made no order goes back.
  - An attempt that nobody paid ends as `abandoned`.
  - One that had become an order, or was given up a day after its deadline, is looked at once too, for a payment that its bank answered late. That look is taken in the week after its 72 hours.
  - One whose payment went back, or is still on its way, is looked at once like that too (24 December 2026). A second payment that its bank answers after the first went back is told to the operator then.
  - When Razorpay can't be asked, the look is taken again.
- Razorpay's own word brings the store back too, at any time: a paid event settles its attempt, whether or not it has ended. The job covers an event that is lost. A press of Pay or Place order on the same bag looks too, and so does the checkout as it opens (ADR 0196).

## Payments that pay for nothing

- A second payment of one Razorpay order is the operator's to refund, as the owner chose (ADR 0138). When Razorpay only holds it, it can be neither refunded nor captured once the order is paid (seen on the real one), and goes back by itself: the report says which of the two it is. It is now told whoever made the order, and when the bank answers it after the order was made. Until now it was told only when the shopper's own confirm made the order.
- An order that a crash left with no payment, and that the operator cancelled before anything told them, gave nothing back: Medusa had no payment to refund, and settle took Razorpay's for the one that had made the order. It is told now, with the same label and words of its own. Should Razorpay's event still bring the payment, the follow-up job gives back what nobody has given back by then (ADR 0191).
- A payment of another amount than the attempt's was never told. It is `razorpay_unmatched_payment` now, once when it is seen and again at the last look. The store doesn't give it back by itself. Such a payment can only come from a setting of the Razorpay account, such as fees charged to the customer, and then every payment is one: the operator has to put that right, and nobody has said what is owed.

## A payment that no attempt names

A database that was brought back from a dump has the attempts of that night, and Razorpay the payments of the day. A review and a restore on real processes showed it: ₹4,794 of three payments that no row named, one of them paid after the restore in a window that had been open before it. Razorpay's signed event was answered with 200, and the store said nothing.

- **Razorpay's word of such a payment is told to the operator**, as `razorpay_unknown_payment`, with the Razorpay order, the payments it holds, and the attempt that had asked for it. Razorpay is asked first, as for any other: one whose money went back is silent, and while it can't be asked the event is tried again.
- **The store never gives it back by itself.** The order it was for may have been made, and its parcel sent, before the restore. Only the operator can find that out.
- A Razorpay order that isn't the store's own, such as a payment link's, is told too. `started_as` then isn't an attempt's id. Silence about a payment costs more than one email.
- A payment for no Razorpay order at all stays out of it: Razorpay captures none, and gives it back.

## When the database is of an earlier moment than the money

A restore (ADR 0149) and a rewind (ADR 0166, as `main` has it) leave the same gap: the rows are of a moment, and Razorpay, Shiprocket and the shoppers are of now. No code can know what a dump doesn't hold, so the operator gets the means to find out.

- **`compare-razorpay` asks Razorpay for every payment and refund since the moment** and holds them against the rows: money that no order has, orders that stand though their money went back, refunds that an order doesn't show, second payments, orders that the store has made again, and what its jobs still have in hand. It only reads. It prints ids, amounts and times, and no shopper: Razorpay's dashboard has them beside the payment.
- **Each refund is a line of its own, and never a sum.** The first form added two refunds up. Admin refused the sum, wrote both down and offered to press again, and the second press sent the money anew. Which refund the store has is said by the rule that writes the others down (`standingOf`, ADR 0191), since sums can't tell one that Razorpay failed from one beside it. One press of Refund has every refund of the payment written down, so the guide has the operator press once and stop. A press for the sum is taken as answered too by now. The guide keeps to one line's amount: a second press by mistake then finds the other refund untold, and sends nothing.
- It reads from an hour before the moment. Razorpay dates a payment by its beginning, and a shopper who was at the bank as the dump was made got an order after it.
- It pages through both of Razorpay's lists over one fixed span, 100 at a time, which is the most the real one gives (it refuses 101). When Razorpay is too busy it waits 5, 20 and 60 seconds. When a page can't be had it compares nothing, since a part would read as if the rest agreed.
- An order made more than five minutes after its payment is named, since the store makes an order again for an attempt that was still open at the moment. It may have had another number, and a parcel, that day.
- **The guide has one section for both ways back**, "After the database went back to an earlier moment", in the order the steps have to be done. While `restore.sh` still waits for its word, ordering is paused in the store that runs and in the new database, and the numbers are moved on in the new one: the store's jobs make orders within two minutes of its start. A shop that sold on in those minutes gave out numbers that were then given out again. Twenty order numbers are left out as well, for a shopper who is at the bank. The invoices of the time between come over whole from the database that is replaced, and the credit notes' numbers as skipped, since a refund that is written down again gets a new note. On a new server a hundred of each number are left out instead. This is the step that ADR 0149 left for later.
- The databases' names and the moment are set once in the operator's terminal, and each command stops without them. `restore.sh back` goes back in time too, with the two names the other way round.
- **What was tried**, on 23 December 2026, from the guide's own text, on stores that `restore.sh` had really restored. Twice with real payments in Razorpay's test mode, 15 bags each. Then by another agent, who found the faults that this section now tells of. And at the end on this change beside ADR 0192's, with stand-ins for Razorpay and Shiprocket, some 30 bags and a day of five hours between: two refunds of one payment, a courier cancelled and one booked again since, an order edited and sent, a payment under way as the dump was made, a shop that sells until the pause, and `restore.sh back`. No money moved at any step, no number was given twice, and each order that had a parcel kept that one. A rewind (ADR 0166), a real Shiprocket and a new server weren't tried, but for the new server's own statement.
- **A parcel is taken over, not booked twice, by what the store itself compares** (ADR 0192). Shiprocket refuses no number that it has had: by its documentation it answers with the order that it has, a cancelled one too. So the guide has an edit and a corrected address made again before Create shipment is pressed, and a second press when the order there is cancelled.
- An order that the store made again can't be marked as sent when its parcel left under its first number: Create shipment would book another, and Admin's Fulfill items is refused. It stands as placed, paid and with its piece reserved, which costs nobody money.

## The deadline that passes while an order is made

Settle looked at the payment in time, and Medusa's check found the hold over a moment later. The payment went back as if the piece was gone. The hold now lasts for as long as settle can take. A hold that runs out all the same is no reason for a refund: the next settle takes the pieces again, as for a late payment.

## The tax of the bag that is paid for

Medusa leaves the GST wrong on a bag in two ways (2.23.1). The same piece added again can get SGST twice in place of CGST and SGST. And a piece whose price crossed ₹2,625 keeps the old rate when only its number changes.

- The start of an attempt has Medusa work the tax out again, then reads the bag again. It does so after every refusal that needs no tax and before the hold, so a bag that takes no cash still hears that. The amount, the content hash and Razorpay's order all come from that second read. It runs for every new attempt, online and in cash. A press that is answered with the attempt it had changes nothing.
- The total doesn't move, since prices include GST. If it did, the press is refused as any moved total is.
- It costs a start about 0.15 s, 0.32 s in place of 0.18 on the machine it was measured on. It is done before the pieces' locks are taken, so shoppers who press Pay for the same pieces at once wait no longer: 0.68 s for four of them, and 0.63 before (16 tries each).
- A bag whose tax can't be worked out, such as one with a piece that lost its GST class, starts nothing and holds nothing. The shopper reads that the payment couldn't start, and Sentry has the error with its route.
- Until now an order with SGST twice couldn't be shipped or invoiced, and one with the old rate was invoiced with too little GST. The guide finds and repairs both.

## What a case showed

- `paid-attempts.spec.ts` has each of these on the booted backend, where every one failed first. The stand-in for Razorpay now refuses what the real one refuses: a second capture, a refund of a payment that is only authorized, and a refund of one that went back whole.
- A real payment carries its order's notes when the checkout sends none, so `payment.authorized` and `payment.captured` name the payment session too, and either makes the order alone. ADR 0103's last line says that they make none, and both fakes hid it: they gave a payment no notes. They do now.
- With the shopper's confirm twice, three events, Medusa's answer to them and the job all at once, 18 rounds of 18 gave one order, one capture and no refund, whether the payment was captured, only authorized or made twice.

## Considered options

- Razorpay's own field on each order (`payment_capture`), so that it always captures by itself. Rejected: nobody has seen whether it wins over an account set to capture by hand, a capture can still be refused, and a case from `main` holds the store to the four fields it sends. The store's own capture doesn't rest on any setting.
- Capture in the provider's authorisation, for every way to an order. Rejected: two cases from `main` hold the provider and Medusa's own route to a payment that stays authorized.
- Making a new payment session for a bag that was put back, so that the first payment still makes the order. Rejected: a session comes with a Razorpay order of its own, which nobody paid.
- Leaving an authorized payment that can't be honoured to go back by itself. Rejected: Razorpay's days are up to five, and an account that captures late would take it after all.
- Refunding a payment of another amount by itself. Rejected, above.
- Giving back a payment that no attempt names. Rejected, above.
- Orders written afresh from Razorpay's payments after a restore. Rejected: Razorpay knows the amount and the shopper's phone, and neither the pieces nor the address.
- The comparison as a job of the store's. Rejected: only a restore makes such a gap, and the operator is there then.
- Visiting every finished attempt each hour. Rejected: one look and Razorpay's own events find the same payments.

## Consequences

- The webhook in Razorpay's dashboard needs three events: `payment.authorized`, `payment.captured` and `order.paid`. Without the first, an account that doesn't capture by itself waits for the browser or the job.
- Each paid event has settle read Razorpay once more, and an order usually has three. A second payment, or one that no attempt names, is told once a day all the same: Redis keeps what was told (`lib/report-once.ts`). On the real Razorpay 28 double payments had been told 2 to 4 times each within a minute, and Sentry, which takes 12 of a kind in an hour, never heard of 12 of them. A Redis that was emptied costs a second report.
- An order whose money couldn't be taken stands until the operator acts. Create shipment refuses it, since the store holds nothing for it (ADR 0192).
- `last_error` also keeps what isn't an error, such as why a payment goes back. It did before.
- This replaces ADR 0137's line that Pay answers a live attempt with the same contents, ADR 0138's on what the job visits once the 72 hours are over, and ADR 0103's on Razorpay's events. The rest of those records stands.
