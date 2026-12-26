---
status: accepted
---

# A refund that failed is told each day, and what Razorpay refused is tried again

## The refund of a payment that made no order

A payment that can't become its order goes back at once (ADR 0138). When Razorpay refuses that refund, as for a balance that is too low, nothing has gone, and the store left it there: it told the operator once, and waited for `refund-attempt`. On 25 December 2026 the owner agreed that the store goes on by itself.

- **The reconciler tries it again under the same receipt, until Razorpay takes it:** once an hour for 3 days, then once a day, for 30 days in all. They count from when the refund first failed, which the attempt keeps (`refund_failing_since`). A payment can wait 3 days itself before it goes back (ADR 0190), and its refund has its 30 days all the same.
- **One receipt, so one refund** (ADR 0191). Razorpay's list is read before each try and after a try that failed. A refund whose answer was lost is found there, and so is one that the operator made in Razorpay's dashboard meanwhile.
- **One that was never sent is tried the same way,** since the backend had no key, or the attempt didn't name its payment. So is one that Razorpay hasn't answered about for an hour. Until that hour is over it is still on its way, as before (ADR 0138), and nobody is told: Razorpay is busy or restarts for minutes, not for hours.
- **One that Razorpay took and then failed is the operator's.** Whether it can still arrive is for Razorpay to say, and nobody can take a second one back (ADR 0199). The job never makes another. At the same pace it only looks whether the whole payment went back since, and ends the attempt when it did. The store may never have heard that Razorpay took it, so what decides is a failed refund under the receipt in Razorpay's own list. `refund-attempt` sends it again, under the receipt with `_2`.
- **The operator is told once each day that it fails,** as `refund_failed` with the attempt. A day is one in India, and each is an issue of its own in Sentry, which emails them of an issue only as it opens (ADR 0206). So a report that is lost is made up for the next day. That it was told today is in Redis: one that was emptied costs a second report in the same issue.
- **Whoever runs `refund-attempt` reads in the log why it failed,** however often they were told that day.
- **The shopper reads that it takes longer.** Until Razorpay takes the refund, the payment-confirming page says: "Your refund of ₹1,650 is taking longer than usual. We're on it, and we'll email you when it goes." It promises no day, since none has begun. The email that a refund has started goes once Razorpay takes it, as before, and one time only. One that Razorpay took and failed keeps the page's usual words, since that email went already.

After the 30 days nothing tries it, and nothing tells of it. `refund-attempt` still sends it.

### How it is built

`reconcileAction` (`modules/checkout/reconcile.ts`) has the pace. The visit is the refund's own workflow, from `refund_failed`. The store's tries go through `refundUnlessFailed` (`modules/checkout/gateway.ts`) and the operator's through `refundGatewayPayment`, which alone makes one again that Razorpay failed. `tellOfAttemptRefund` (`lib/attempt-refunds.ts`) is the one place that tells of an attempt's refund. The attempt's answer says `refund_delayed` while Razorpay hasn't taken the refund, and the page goes by that.

An attempt's last look (ADR 0190) comes before the next try of its refund, as before: the tries write the time of a visit, which would say that the look had been.

`compare-razorpay` (ADR 0190) lists such a payment as left to the store while the job tries it, and as money that nothing gives back once Razorpay failed its refund or the 30 days are over.

A refund that failed before the attempts kept since when is tried at the job's next run after the release, and its 30 days start then.

### Tests

- `attempt-refunds.spec.ts` has it on the booted backend, with the clock moved: refused and then taken an hour later; every try of the 30 days, for a payment that had waited 3 days itself, and one report on each of those days; an answer that was lost; no answer for an hour; one that was never sent; and one that Razorpay failed, also when the store hadn't heard that it was taken, and also when the money went back from the dashboard; and what `compare-razorpay` says of each.
- The pace is in `reconcile.unit.spec.ts`, what stops the store's own try in `gateway.unit.spec.ts`, the issue of each day in `report.unit.spec.ts`, and the page's words in the storefront's `confirming.test.ts` and the browser's `checkout/confirming.spec.ts`.
- Old cases that change: a refused refund that is never tried again ("never visits …" in `reconcile.unit.spec.ts`, and the title of "raises a refused refund in Sentry …" in `reconcile.spec.ts`), and in `report.unit.spec.ts` the label of a report that has no issue of its own.
- Tried on 26 December 2026 in Razorpay's Test Mode, with the job's own runs, and the attempt's times set back an hour in the database between them. Razorpay refused to give back more than was paid: the page had the new words, and no email went. Once the amount was right the next try went, with one refund at Razorpay and one email, and the attempt ended as refunded. A refund whose answer was cut on its way to the store counted as failed after its hour, and the next try found it and made no second one. Test Mode fails no refund, so Razorpay's list said so only on its way to the store: the job looked again an hour later and sent nothing.

### Considered options

- A list of these refunds in Admin. Not yet: Admin has no page of a payment that made no order, and the report names the attempt and what to run.
- Trying for ever. Rejected: a refund that Razorpay refuses for 30 days needs somebody, and by then they have had 30 emails.
- Telling of each try. Rejected: 72 emails in the first three days say no more than three.

## An order's refund that waits for the operator

Two kinds of an order's refund don't go, and nothing sends them by itself: one pressed in Admin that never reached Razorpay (ADR 0191), and one that Razorpay took and the shopper's bank then failed (ADR 0199). Sentry was told of the first once, so a report that was lost, or an email that nobody acted on, left the shopper without the money. It was told of the second for 30 days. On 25 December 2026 the owner decided that such a refund is told until it is dealt with, with an email each day.

- **It is on a list from the look that finds it.** The list is the table `waiting_refund` of a module of its own, `refunds`: the order, the payment, the refund, what of it is still to go, when it was asked for and when the operator was last told. It is in the database, so a Redis that was emptied changes nothing.
- **The follow-up job tells of each once a day**, as `refund_failed`, with no end but the refund's own. It looks at Razorpay first, so what went back from the dashboard since is found and nobody is told of it. When Razorpay can't be reached, that failure is reported, and the job looks again an hour later.
- **Each order has an issue of its own in Sentry each day**, by the day in India. Sentry emails as an issue opens, and says nothing of the next report while it is open.
- **Order operations lists each**, with its amount and a Dismiss button. One that never reached Razorpay has when it was pressed, and what went back from the dashboard since, which may have been for it.

### When it is over

| A refund that                      | is over once                                                                                                                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| never reached Razorpay             | a refund of its amount went after it, from Admin or from the dashboard; the order is cancelled, since all of its money goes back by itself; or the payment has less than Razorpay's least refund left |
| Razorpay took, and the bank failed | it went again: by Send it again, by Refund for its amount, or from the dashboard. A cancellation doesn't end it, since only the operator sends it there too (ADR 0199)                                |
| either of them                     | the operator presses Dismiss                                                                                                                                                                          |

- **One that the dashboard had replaced by the time the store finds out isn't listed.** The operator is told once that it is taken for the one they pressed, as before.
- **One that was sent again stays on the list until Razorpay has processed it.** Nobody is told of it meanwhile. The bank can fail that one too, days later, and the job's own looks end 30 days after the refund was first asked for.
- **One that is pressed again and never arrives either** is one refund still: the later press takes the place of the first on the list, and the operator is told at once.
- **A refund that Razorpay refuses at the press** isn't listed. The operator read in Admin that nothing was sent.

### Dismiss

- It ends the daily report, for a refund that nobody means to send any more or that was settled another way. It moves no money. The row stays, with who dismissed it and when.
- **A refund that never reached Razorpay goes from Order operations with it.** Refund sends one at any time.
- **One that the bank failed keeps its line and its Send it again,** since Admin's own Refund can be off, and then that button is the only way to send it. The line says when its report was dismissed.
- A refund that is sent again and fails again is another failure. It is told of anew, though the first was dismissed.
- `POST /admin/orders/:id/refunds/:refund_id/dismiss` runs under the lock of the order's refunds (`pressDismiss`, `lib/order-refunds.ts`). Order operations goes by what Razorpay says at that moment, so it can show a refund that no look has listed yet. So one that the bank failed is looked up at Razorpay first, and listed as dismissed.

### Tests

- `waiting-refunds.spec.ts` has it on the booted backend: a first report that Sentry lost, a Redis that was emptied, two orders and two days, each end in the table, Razorpay away, and Dismiss.
- `refund-work.unit.spec.ts` has the edges of the two rules (`isStillUnsent`, `ordersToTellOf`), `report.unit.spec.ts` the issues, and the widget's unit cases its words. The browser's `order-operations.spec.ts` dismisses one of each kind.
- Tried on 26 December 2026 in Razorpay's Test Mode, with two refunds cut off before they left the backend. Razorpay held neither, the job told of each, and Admin listed both. The first, pressed again, went and was off the list. A day on, with the times set back in the database, the job told of the second alone, and after Dismiss of nothing. That Sentry emails each day wasn't seen there.

### Considered options

- The list in Redis, where the last report was kept until now. Rejected: a Redis can be emptied, and who dismissed what has to stay.
- No list, and the rule read from Medusa's own rows each day. Rejected: Medusa hides a refund that didn't go, a refused one among them, and has nowhere to write that one was dismissed.
- Dismiss takes the button away as well. Rejected: a dismissal by mistake would leave no way to send the money from Admin.

### Consequences

- A refund that is still to go sends an email a day until somebody acts. That is the point, and Dismiss is there for the rest.
- An order's other `refund_failed` reports open an issue each day too, such as a cancelled order's refund that Razorpay goes on refusing.
- Cancel order reads the list once for each payment by Razorpay, beside its look at Razorpay.
- One migration, `refunds`: a new table, which nothing that runs before it reads.

## What a cancelled order has still to refund

Medusa cancels an order whether or not Razorpay takes its refund, and its own message in Admin is green either way. The follow-up job gives the money back later, and tells of each try that fails (ADR 0191). But whoever had just pressed Cancel order read on the order's page only that it was cancelled, and could take the money for gone.

- **Order operations says it first:** "₹1,650 still to refund. The store tries again by itself." The press answers as before, since the order is cancelled, and Medusa's message can't be reworded.
- **It is what the order's payments by Razorpay have left,** the amount that the shopper reads on their page (`leftToGiveBack`, `lib/order-view.ts`). Cash, and a part that was marked as paid, aren't in it: the store tries neither, and the operator sends them by UPI. A refund that the bank failed isn't either, since it has a line of its own with Send it again. So no two lines name the same money.
- **Once the job has stopped it says:** "₹1,650 still to refund. The store has stopped trying. Press Refund." That is 30 days after the cancellation. The words go by the job's own rule (`isStillTried`, `lib/waiting-refunds.ts`), so they are the first ones again when the job has a new reason to look: a press of Refund that had no answer, or a refund on the list above, which has it look each day. Such a look gives back everything that the order has left.
- **Refund takes the amount that the line names.** Admin's form starts with the whole payment, which is too much when a part went back before. The press is refused with the right amount, as before, and it no longer says that the store sends that by itself once it has stopped. Of cash it says that the operator sends it by UPI, and less than Razorpay's least refund counts as gone.
- **It goes by itself once the money has gone.** The widget reads the order again each minute while the line is there, and has the page read it again when the line goes. So the job's refund shows under Payments too, without a reload.
- **A refund that went while its answer was lost** counts as still to go until the store's next look finds it, within about 15 minutes. So does one that the bank failed before the store had heard that Razorpay took it. Nothing asks the operator to press meanwhile, and a press sends no second one.

### Tests

- `waiting-refunds.spec.ts` has it on the booted backend: refused at Cancel order and then given back by the job; beside a part that was marked as paid, in cash, and beside a refund that the bank failed; after the 30 days, when Refund sends it; and each reason that has the job look for longer. `refund-work.unit.spec.ts` has the edges of the 30 days.
- The browser's `order-operations.spec.ts` cancels an order while Razorpay refuses, and sees the line go without a reload.
- Tried on 26 December 2026 in Razorpay's Test Mode, on two orders of which ₹1 had gone back before. Each refund of Cancel order was asked for with more than was paid on its way out, so Razorpay itself refused it: Medusa's message was green, and the line named the rest, at 390 and at 1,280 px. The job's own run gave back the first order's, and the line went from the page that had stood open since. The second order was put back 31 days in the database: the words were the later ones, and Refund sent the rest.

### Considered options

- An error for the press of Cancel order when Razorpay refuses. Rejected: the order is cancelled and its pieces are on sale again, and whoever reads an error presses again.
- A button beside the line. Rejected: Admin's Refund is there for as long as the payment has something left, and sends it.
- Asking Razorpay for its list each time the panel is read. Rejected: the job does so within minutes, and the page would wait for Razorpay each time.
