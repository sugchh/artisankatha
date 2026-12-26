---
status: accepted
---

# A refund email names the right money and reason, and a shopper who paid twice is told

## A payment that a cash order took the place of

A shopper can press Pay, order the same bag in cash, and only then have the bank say yes: the payment window was open in another tab, or the bank answered late. The bag is the cash order's by then, so the payment goes back (ADR 0138). The store went by one reason for whatever had taken the bag from its payment, and said "Your bag changed while you paid". On 25 December 2026 the owner chose the words for this one: "You chose cash on delivery after paying online, so we're refunding your ₹1,550 online payment."

- **It is a reason of its own, `paid_in_cash_instead`.** The attempt keeps it, and its answer carries it as `refund_reason`, beside those of ADR 0190.
- **The email's subject is "We're refunding your online payment"**, since "We've started your ₹1,550 refund" can read as if the order itself was given back. The owner's sentence is its preview line and its first words. Then it says what every such email says: where the money goes and how long it takes. It says nothing of the bag, and doesn't apologise for what the shopper chose.
- **The payment-confirming page says the same sentence**, then that the money goes back to the account and by when. Once the refund is made it says so in the past. While Razorpay hasn't taken the refund, the words are those of any other: it takes longer than usual (ADR 0200).
- **The checkout goes to that page**, where it stayed and asked the shopper to check their bag and pay again: when its window hands the payment back, and when it asks the store about a window that is gone (ADR 0203).
- **It isn't one of the three payments that close paying online for a day** (ADR 0195). Those went back for a changed bag. This one has a cash order beside it, and cash orders have a limit of their own. A hold that ran out before its payment came stays among the day's six, as with every payment that goes back.

### When the reason is this one

**Only when the bag became that cash order**, whoever finds the payment: the shopper's confirm, Razorpay's word, the job, or its last look. It is so too when the cash order was cancelled since, and when the operator gave the payment back in Razorpay's dashboard before the store looked.

- A cash order that wasn't made is no reason. Place order ends the attempt before it as it starts, so when its order then fails, a payment that comes goes back in the words of a changed bag.
- A payment that is there when Place order is pressed makes the online order, and no cash order (ADR 0196). When the address changed since, that press sends the payment back before it orders anything. The shopper did change something, and reads so.
- A bag whose pieces changed after the payment, and that was then ordered in cash, gets the new words when the payment comes after that order. Both are true of it, and the cash order is what the shopper has.
- What went back before this release keeps its words.

**A payment that comes while the cash order is being placed waits.** Place order holds the pieces, then makes the order, and the bag's lock is free for an instant between the two. Settle decides nothing then, since it can't know whether there will be an order. It answers as it does while Razorpay can't be asked: the confirm goes to the payment-confirming page, Razorpay's event is tried again after a minute, and the job comes back at its next run, two minutes later, also to a payment that it otherwise visits once an hour (ADR 0138). A cash press that a dead backend left behind holds the payment up for as long as its own hold at the most, ten minutes.

### Tests

`paid-attempts.spec.ts` has the payment that comes after the cash order at the confirm, at Razorpay's event and at the job's visit, with the email as it was sent; the one whose order was cancelled and whose money the operator sent back; the cash order that wasn't made; the payment that comes while it is being placed; and the one whose cash press died halfway. `pay-limits.spec.ts` has three of them in a day. `second-tab.spec.ts` has two tabs in a browser, the page and the email.

### Considered options

- The reason worked out as the email and the page are written, from what the bag is by then. Rejected: a payment that went back for a changed bag would change its reason once that bag was ordered in cash a day later, and the limits would forget it.
- The words of a changed bag when the pieces changed too. Rejected: the shopper has a cash order, and an email about a bag that is no more tells them nothing that they can act on.
- "We've started your ₹1,550 refund" as the subject here too. Rejected, above.
- One lock over both halves of Place order, so that no payment can come between them. Rejected: settle takes the attempt's lock before the bag's (ADR 0167), and the start takes the bag's alone.
