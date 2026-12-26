---
status: accepted
---

# Refund asks once whether a refund is meant, and says every reason at once

Some refunds are the operator's to decide. The price of a broken piece can go back before the piece does, and a shopper can be given more than a return comes to. The store can't tell such a refund from a slip, so it asks the operator, once, however many rules have a doubt. On 25 December 2026 the owner decided that a refund past what a return comes to is asked about too, and so is one of an amount that went already.

## The question

- **A rule that has a doubt about a refund doesn't refuse it for good. It asks.** The first press that meets one sends nothing and says why. The next press for the same payment and amount goes when it carries a refund reason. One without a reason gets the same words again.
- **Every doubt is said at once**, so nobody answers one question to meet the next. With one doubt, the words end in how to go on from that one. With more, they end "If you mean it all the same, choose a refund reason and press Refund again."
- **The first press is asked about even when it has a reason.** An operator who always chooses one is still told once.
- A doubt that the operator hasn't read of asks again, such as one that came up between two presses.
- The store remembers for an hour what the operator has read, in Redis, by the payment, the amount and what the payment has left. So a second payment of the order is asked about by itself, and once a refund has gone the same amount is another refund. A Redis that was emptied costs one more question.
- **A question counts as read once its answer has gone out to a browser that was still there**, for the presses that begin after that. So each of two presses sent together is asked, and an answer that nobody was there for is given once more.
- A cash refund is asked about in the same way. The operator sent that money before the press, so the words say that nothing was written down.

## What has a doubt

- **A refund of this amount went, and an answer in words said so** (`heldFor`, `lib/refund-work.ts`). Some presses are answered in words though money went (ADR 0191): the press sent a refund again that the bank had failed, the refund went and couldn't be written on the order, or it was one that no press had been answered about, such as one that the job found. The next press for that amount may be for the same money. Admin reads "Razorpay already made a refund of ₹500 at 8:05 pm on 25 December. If you mean to send another ₹500, choose a refund reason and press Refund again." The time is Razorpay's own, on India's clock.
  - It is asked for the refund's own amount, for the sum of several that one answer told of, and for the whole of a refund that the bank failed when only its rest was still to go. Another amount isn't asked about.
  - **This doubt has no end of its own.** The payment's data keeps it on the record of the refund (`held_for`), beside Razorpay's id and time of it (`created_at`). So a day later, or with an emptied Redis, a press is still asked. A press with a reason ends it once its money has gone, and not when Razorpay refused it.
  - A refund that the bank fails is no longer one that went. The one that is sent in its place is another, and is asked about by itself.
  - Two refunds of one amount that were each answered as done leave no such doubt, and both go.
- **More than is owed now** (ADR 0191), with the words that it had: a refund that takes no account of what went back before, or one for pieces that aren't back yet.
- **Nothing more is owed for the pieces that came back** (`isSettledReturn`, `lib/refund-work.ts`). It holds once a piece of the order was received, whole or damaged, and Medusa offers nothing more. A piece that is only asked back isn't here yet, and is the rule above. Admin reads "This order owes nothing more for the pieces that came back. If you mean to give more than that, such as the delivery, choose a refund reason and press Refund again."
- **A parcel that the courier brought back owes the whole payment**, the delivery too, and its shopper reads "We'll refund" until all of it has gone (ADR 0206). Medusa counts the pieces alone, so the store goes by what the page says (`owedForReturned`), and what is left goes at the first press.
- **An order with no return has no such doubt.** A refund for goodwill goes at the first press.
- While something is still owed for the pieces, the first rule alone holds, so the delivery can go back beside the price of a piece.

## What isn't asked

- A refund that the store knows already keeps the answers of ADR 0191: one that nobody has heard of yet, one that Razorpay failed, and one that waits for its answer. They come before the question, and aren't the question: the press after one of them is still asked, with a reason or without.
- A cancelled order gives back all that is left, so nothing of it is in doubt.
- A UPI transfer whose first amount was typed too low (ADR 0191) keeps its own words, which name the missing amount. They say every doubt about that amount as well, and the press for it isn't asked about again.

## In the code

A rule is one more `Doubt` in the list that a press hands to `refuseUnmeant` (`lib/refund-meant.ts`): its name, its reason, and how to go on when it is alone. The gate knows no rule. It refuses with a `RefundUnmeant`, and `pressRefund` has that noted once the answer has gone out, as it marks which refunds an answer spoke of (`recordsTold`).

## Tests

- `refund-meant.spec.ts`, on the booted backend: a return that is settled, online and in cash; one question for each amount and payment, and another once a refund has gone; a transfer whose missing amount has a doubt of its own; two presses sent together, and one whose browser had gone; and an amount that went already, after a failed refund was sent again, after the order couldn't be written, a day later, with an emptied Redis, beside another doubt, and after Razorpay refused the press that was meant.
- `parcel-back.spec.ts` has the delivery of a parcel that came back, which goes by itself after the price of the piece.
- `refund-meant.unit.spec.ts` has the question with two doubts and when it counts as read, and `refund-work.unit.spec.ts` what a settled return is and which amounts are held for a refund that went.
- One old case of `refunds.spec.ts` changes: the refund past what a return came to, at its end, is asked about and goes with a reason. So is the last press of five more, each after an answer in words: "is recorded by the job from 10 minutes on …", "is told to the next press, and sent no second time …", "is told to the next press when the browser had gone …", "goes once when the press that sends it again hears nothing …" and "is what the press for its amount sends, in words …". Eight others there and two of `money-together.spec.ts` read the new end of those words.
- Tried on 25 December 2026 on Razorpay's Test Mode, with two of a piece paid in Razorpay's own window and one of them received. The refund of its price went. The next press without a reason sent nothing, and neither did a first one with a reason. That one pressed again sent its ₹1, and Razorpay then held the two refunds.
- Tried there too with a refund of ₹3 whose answer was cut off on its way to the store. The job found it. The next press read that it had gone, the one after it read the question, with the amount and the minute that Razorpay's own list has, and one with a reason sent one more. With another refund, of ₹5, two presses with a reason were sent together: each read the question and sent nothing, and a later one sent its ₹5.

## Considered options

- A question for each rule. Rejected: a press could then be refused twice in a row, and the second reads as if the answer to the first hadn't counted.
- No question when the first press has a reason. Rejected: an operator who always chooses one would never read why the store asks.
- Refusing for good. Rejected: goodwill is the operator's to give.
- Asking about every refund that isn't owed, on an order with no return too. Rejected: that is what goodwill is, and no return says that anything was settled.

- The question about an amount that went, kept in Redis for an hour as the others are. Rejected: only the operator can say that another is meant, and an hour that passes doesn't say so.
- That question for every second refund of an amount. Rejected: Admin has said of the first that it is done, and two pieces can cost the same.
- Nothing asked of a press with a reason just after an answer in words. Rejected: that answer doesn't give the refund's time, and an operator who always chooses a reason wouldn't read it.

## Consequences

- A refund with a reason that Razorpay refused goes at the next press within the hour with no new question.
- Refunds that were told of before this release keep no such doubt. Their time at Razorpay is written down at the next look.
- This adds to ADR 0191, "What always holds" and "A refund before the piece is back".
- No package is added, and no migration.
