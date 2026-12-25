---
status: accepted
---

# Refund asks once whether a refund is meant, and says every reason at once

Some refunds are the operator's to decide. The price of a broken piece can go back before the piece does, and a shopper can be given more than a return comes to. The store can't tell such a refund from a slip, so it asks the operator, once, however many rules have a doubt. On 25 December 2026 the owner decided that a refund past what a return comes to is asked about too.

## The question

- **A rule that has a doubt about a refund doesn't refuse it for good. It asks.** The first press that meets one sends nothing and says why. The next press for the same payment and amount goes when it carries a refund reason. One without a reason gets the same words again.
- **Every doubt is said at once**, so nobody answers one question to meet the next. With one doubt, the words end in how to go on from that one. With more, they end "If you mean it all the same, choose a refund reason and press Refund again."
- **The first press is asked about even when it has a reason.** An operator who always chooses one is still told once.
- A doubt that the operator hasn't read of asks again, such as one that came up between two presses.
- The store remembers for an hour what the operator has read, in Redis, by the payment, the amount and what the payment has left. So a second payment of the order is asked about by itself, and once a refund has gone the same amount is another refund. A Redis that was emptied costs one more question.
- A cash refund is asked about in the same way. The operator sent that money before the press, so the words say that nothing was written down.

## What has a doubt

- **More than is owed now** (ADR 0191), with the words that it had: a refund that takes no account of what went back before, or one for pieces that aren't back yet.
- **Nothing more is owed for the pieces that came back** (`isSettledReturn`, `lib/refund-work.ts`). It holds once a piece of the order was received, whole or damaged, and Medusa offers nothing more. A piece that is only asked back isn't here yet, and is the rule above. Admin reads "This order owes nothing more for the pieces that came back. If you mean to give more than that, such as the delivery, choose a refund reason and press Refund again."
- **A parcel that the courier brought back owes the whole payment**, the delivery too, and its shopper reads "We'll refund" until all of it has gone (ADR 0206). Medusa counts the pieces alone, so the store goes by what the page says (`owedForReturned`), and what is left goes at the first press.
- **An order with no return has no such doubt.** A refund for goodwill goes at the first press.
- While something is still owed for the pieces, the first rule alone holds, so the delivery can go back beside the price of a piece.

## What isn't asked

- A refund that the store knows already keeps the answers of ADR 0191: one that nobody has heard of yet, one that Razorpay failed, and one that waits for its answer. They come before the question.
- A cancelled order gives back all that is left, so nothing of it is in doubt.
- A UPI transfer whose first amount was typed too low (ADR 0191) keeps its own words, which name the missing amount. They say every doubt about that amount as well, and the press for it isn't asked about again.

## In the code

A rule is one more `Doubt` in the list that a press hands to `refuseUnmeant` (`lib/refund-meant.ts`): its name, its reason, and how to go on when it is alone. The gate knows no rule.

## Tests

- `refund-meant.spec.ts`, on the booted backend: a return that is settled, online and in cash; one question for each amount and payment, and another once a refund has gone; a transfer whose missing amount has a doubt of its own.
- `parcel-back.spec.ts` has the delivery of a parcel that came back, which goes by itself after the price of the piece.
- `refund-meant.unit.spec.ts` has the question with two doubts, and `refund-work.unit.spec.ts` what a settled return is.
- One old case of `refunds.spec.ts` changes: the refund past what a return came to, at its end, is asked about and goes with a reason.
- Tried on 25 December 2026 on Razorpay's Test Mode, with two of a piece paid in Razorpay's own window and one of them received. The refund of its price went. The next press without a reason sent nothing, and neither did a first one with a reason. That one pressed again sent its ₹1, and Razorpay then held the two refunds.

## Considered options

- A question for each rule. Rejected: a press could then be refused twice in a row, and the second reads as if the answer to the first hadn't counted.
- No question when the first press has a reason. Rejected: an operator who always chooses one would never read why the store asks.
- Refusing for good. Rejected: goodwill is the operator's to give.
- Asking about every refund that isn't owed, on an order with no return too. Rejected: that is what goodwill is, and no return says that anything was settled.

## Consequences

- A refund with a reason that Razorpay refused goes at the next press within the hour with no new question.
- This adds to ADR 0191, "A refund before the piece is back".
- No package is added, and no migration.
