---
status: accepted
---

# The limits let a crowd pay, count one mailbox once, and end every hold

## Every hold ends

A payment attempt holds its pieces for ten minutes (ADR 0137), and a payment that was made has 72 hours to become its order (ADR 0190). On 25 December 2026 the owner agreed when both end for a payment whose order can't be made yet, such as while Razorpay refuses its capture.

- **The 72 hours count from the attempt's first deadline, whatever its status.** Settle moves the deadline while it makes an order, so the first one is worked out from when the attempt was made. That goes for an attempt that is `settling` as for one that is `late`.
- **A try holds the pieces for as long as it may take**: two minutes, or ten fresh ones for a late payment, whose pieces are taken again. When it makes the order, the deadline stays there.
- **After a try that made no order the deadline is two minutes past the first one at the most.** From then on the pieces are on sale between the tries. The next try takes them again when they are free, and sends the payment back when another shopper has them. It goes for the shopper's confirm, a press of Pay or Place order, and Razorpay's event.
- **The job's visits keep the ten minutes that they take** for a late payment (ADR 0138): at each run in an attempt's first half hour, and once an hour after it, until the 72 hours are over. Another try in those minutes leaves the job's deadline as it is.
- **The last look ends it** (ADR 0190): within an hour after the 72 hours the money goes back, and the pieces are on sale. Inside them a payment still makes its order as soon as one can be made.
- **Razorpay's list of an order's payments decides what was paid** (ADR 0010). A payment that a browser names is the one taken when Razorpay signed it. Details that Razorpay didn't sign count for nothing, and the payment keeps nothing of what a browser sent. The store's own confirm still refuses such details with 400, and changes nothing.

How it is built: `settleWindowEnd` has the 72 hours and `deadlineAfterTry` the deadline, both in `modules/checkout/attempt.ts`. Settle writes the deadline with the failure, in its one write. A try that breaks off halfway, as when the backend dies, writes nothing, so its pieces stay held for the time that it took them for.

`attempt-ends.spec.ts` has this on the booted backend, with the clock moved: a confirm every minute, the last minutes of the 72 hours, the other shopper who gets the piece, and an order that is made in the last hour.

On the real Razorpay in test mode, 25 December 2026, two payments were made in its own window. The first had unsigned details beside it on the bag's payment session: the confirm made its one order, with one payment captured and nothing given back, and a second confirm answered the same order. The second was on an attempt whose 72 hours were set to be over in the database: a confirm changed nothing, and the job's next run gave the whole payment back.

Considered:

- A column with the first deadline. Rejected: the moment an attempt was made says the same, also of the rows there are.
- The first deadline as the end of every hold, with no two minutes after it. Rejected: a try that fails for a moment, just before the deadline, would leave the pieces to somebody else before the job's next visit.
