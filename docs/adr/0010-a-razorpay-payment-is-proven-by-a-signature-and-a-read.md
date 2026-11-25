---
status: accepted
---

# A Razorpay payment is proven by a signature and a read

A shopper pays in Razorpay's window, and then the browser says that the payment is done. The backend believes neither the browser nor the amount it names. When the browser sends a payment's id and signature, the signature must be Razorpay's. Then the backend always reads the order's payments at Razorpay, and takes one that is of this order, of the whole amount, in rupees, and captured or authorized. The provider is the store's own, in `apps/backend/src/modules/razorpay`, and it calls Razorpay with `fetch`. The owner chose both on 25 November 2026.

## Considered options

- The signature alone. It needs no request to Razorpay. It says that Razorpay made this payment of this order, and not how much was paid or whether Razorpay still holds the money.
- The read alone. It is less code, and it says everything about the money. Razorpay's docs call the check of the signature mandatory, and the old store does both.
- The `razorpay` package for the calls: one dependency for four calls.
- A community plugin: somebody else's code would decide which payments the store accepts.

## Consequences

- Medusa's amount, in whole paise, sets the Razorpay order's amount. The session keeps that amount, and nothing that a browser sends changes it.
- A cart without a payment that passes both checks makes no order. With no signature the read alone decides, so a webhook can finish an order in round 3.
- Placing an order waits for one request to Razorpay. While Razorpay is down, no order is made, and a payment that was made stays at Razorpay.
- Money can reach Razorpay without an order, when the browser closes or the bag changes while the window is open. Round 3 brings the webhook and a hold on the bag.
- The backend keeps the payment's id, and nothing else of the payer.
- A key id must start with `rzp_test_`, or the backend doesn't start. Without keys it takes cash only. Going live means changing that rule, and that needs a decision of its own.
