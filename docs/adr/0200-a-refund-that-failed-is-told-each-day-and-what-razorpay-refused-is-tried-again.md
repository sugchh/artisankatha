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
