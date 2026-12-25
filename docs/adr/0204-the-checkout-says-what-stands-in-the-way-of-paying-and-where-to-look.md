---
status: accepted
---

# The checkout says what stands in the way of paying, and where to look

## A payment that is open for another bag

An account pays for one bag at a time (ADR 0137). A shopper can have two: one on their phone and one on their laptop, or a payment window left open in another browser. On 25 December 2026 the owner chose what the second bag's press says: "You have another payment open. Finish it, or try again after 8:05 pm."

- **The time is the end of that payment's hold**, in India, rounded up to the minute, so the hold is over at the minute that the shopper reads. It says "tomorrow" beside a time after midnight, as the limits do (ADR 0195).
- **Pay and Place order read the same**, since one hold at a time stands for both ways to pay. Once the payment is made or its hold is over, the next press goes on.
- **The press says it, and the page before it doesn't.** The checkout closes neither way to pay: the bag that is being paid for answers its own payment, and the other payment may be over by the time of a press.
- **It is the account's own payment alone.** Another account of the same mailbox reads nothing of it (ADR 0210).
- **The limit on presses keeps its words**: "That's a lot of tries. Wait up to 10 minutes, then try again." So does a press beside a cash order that is being placed that very moment, which nobody can finish.
- **Where the time isn't known**, since the store doesn't answer or the hold ended just then, the words are "You have another payment open. Finish it, or try again in 10 minutes." No hold is longer than that.

How it is built: the refusal is `rate_limited` as before, with why (`details.reason: "payment_open"`) and words of its own, by which the storefront knows it. A refusal can't carry the time, since Medusa's SDK keeps only its status and its words. So the press asks `GET /store/customers/me/online-payment`, which also says when paying online opens again, and reads `open_payment.ends_at`. `openPayment` in `modules/checkout/holds.ts` picks the payment for both.

`pay-limits.spec.ts` has the refusal, the read and the press once the hold is over, on the booted backend. `limits.spec.ts` has the words and their time in a browser, for Pay and for Place order, and the words of the limit on presses. Each failed first, or on a copy that took one refusal for the other.

On the real Razorpay in test mode, 25 December 2026, Razorpay's own window was open for one bag on a laptop, whose hold ran until 3:55:24 am in India. Pay and Place order for another bag on a phone both said "try again after 3:56 am", and nothing was started for it. Then the laptop paid and got its order, and the phone's next Pay opened the window.

Considered:

- The time in the refusal's own words. Rejected: the storefront knows a refusal by its words (ADR 0075), and a time in them would make each one different.
- The time of the press after, when three holds of the hour went unpaid as well. Rejected: a shopper who finishes the open payment meets no pause, and one who doesn't reads of it at that press (ADR 0195).
- A read that is told which bag asks, to leave that bag's own payment out. Rejected: an account has one payment open at a time, and with two, as when a late payment took its pieces again, the one that ends last is named.
