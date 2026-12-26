---
status: accepted
---

# A refund that failed is told each day, and what Razorpay refused is tried again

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
- One old case changes: the one of `report.unit.spec.ts` that took `refund_failed` for a label with no issue of its own.

### Considered options

- The list in Redis, where the last report was kept until now. Rejected: a Redis can be emptied, and who dismissed what has to stay.
- No list, and the rule read from Medusa's own rows each day. Rejected: Medusa hides a refund that didn't go, a refused one among them, and has nowhere to write that one was dismissed.
- Dismiss takes the button away as well. Rejected: a dismissal by mistake would leave no way to send the money from Admin.

### Consequences

- A refund that is still to go sends an email a day until somebody acts. That is the point, and Dismiss is there for the rest.
- An order's other `refund_failed` reports open an issue each day too, such as a cancelled order's refund that Razorpay goes on refusing.
- Cancel order reads the list once for each payment by Razorpay, beside its look at Razorpay.
- One migration, `refunds`: a new table, which nothing that runs before it reads.
