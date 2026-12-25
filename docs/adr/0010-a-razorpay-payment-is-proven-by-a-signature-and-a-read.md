---
status: accepted
---

# A Razorpay payment is proven by a signature and a read

A shopper pays in Razorpay's window, and then the browser says that the payment is done. The backend believes neither the browser nor the amount it names. A payment's id that the browser sends counts when Razorpay's signature of it is right, and otherwise not at all (ADR 0210). The backend always reads the Razorpay order and its payments at Razorpay. The order must be the one that was made for this payment session, and its payment must be of the whole amount, in rupees, and captured or authorized. The provider is the store's own, in `apps/backend/src/modules/razorpay`, and it calls Razorpay with `fetch`. The owner chose both on 25 November 2026.

## Considered options

- The signature alone. It needs no request to Razorpay. It says that Razorpay made this payment of this order, and not how much was paid or whether Razorpay still holds the money.
- The read alone. It is less code, and it says everything about the money. Razorpay's docs call the check of the signature mandatory, and the old store does both.
- The `razorpay` package for the calls: one dependency for four calls.
- A community plugin: somebody else's code would decide which payments the store accepts.

## Consequences

- Medusa's amount, in whole paise, sets the Razorpay order's amount, and the payment is compared with that order. Medusa 2.22.6 saves what a browser sends with a session before the provider answers, so the session's data proves nothing. The order's receipt is the session's id, which Medusa passes apart from the data, and any other receipt is refused. A security review found this on 25 November 2026: one payment had bought two bags.
- Medusa 2.22.6 completes a cart with a payment session's own amount. When a start of a payment fails, Medusa makes the session before it again with its old amount, and the bag may have grown since. A hook on `completeCartWorkflow` refuses a cart when a session's amount isn't the cart's total, for cash too. The check of a security review on 25 November 2026 had made an order of ₹2,250 with ₹849 paid.
- A cart without a payment that passes both checks makes no order. With no signature of Razorpay's the read alone decides, so a webhook can finish an order in round 3.
- Placing an order waits for two requests to Razorpay, side by side. While Razorpay is down, no order is made, and a payment that was made stays at Razorpay.
- Money can reach Razorpay without an order, when the browser closes or the bag changes while the window is open. Round 3 brings the webhook and a hold on the bag.
- The backend keeps the payment's id, and nothing else of the payer.
- A key id must start with `rzp_test_`, or the backend doesn't start. Without keys it takes cash only. Going live means changing that rule, and that needs a decision of its own.
