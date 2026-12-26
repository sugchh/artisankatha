---
status: accepted
---

# A refund email names the right money and reason, and a shopper who paid twice is told

## A cancelled order of which some had gone back before

An order can be cancelled after a part of it went back, such as ₹250 for a flaw. The cancelled email, its preview line and the order's page added up every refund of the order and said that everything paid had just started back. The shopper waited for ₹1,650 when ₹1,400 was on its way, and the ₹250 had come a week before.

- **The three name the two apart:** "We sent back ₹250 earlier. We've started a refund of the other ₹1,400, back to the account you paid from. It should reach you within 5 to 7 working days."
- **While Razorpay hasn't taken the rest:** "We sent back ₹250 earlier. The refund of the other ₹1,400 hasn't started yet. It goes to the account you paid from. We'll email you as soon as it has started." The page changes to the words above once it has, and the refund email goes then (ADR 0191).
- **When all of it had gone back before:** "We sent back everything you paid, ₹1,650, earlier." Nothing more is promised.
- **The preview line** has the same in one sentence, begun or not: "We sent back ₹250 earlier, and the other ₹1,400 goes back to the account you paid from." The subject names no money, as before.
- **A part by UPI** keeps ADR 0191's rules: what was marked as paid and is still to send comes last, "We'll send the other ₹1,499 to you by UPI", and what went by UPI before the cancellation had an email of its own and isn't named. The amounts then come to less than was paid, so none of them is called "the other". To a shopper who paid in cash, all of the words speak of UPI.
- **A refund that the bank failed before the cancellation** isn't named as sent earlier, since the shopper hasn't got it. It counts with what goes back now, as a refund that the bank fails later does.
- **With no earlier refund** every word is as before.

### How it is built

- **Cancel order writes what had gone back by then on the order**, just before Medusa cancels it: `refund_earlier_paise`, in whole paise, in the order's metadata (`noteGivenBack`, `lib/order-refunds.ts`). Nothing tells the two apart afterwards. Medusa makes the cancellation's refund before it dates the cancellation, and a refund whose answer was lost keeps the date of its first try.
- It comes after the look at Razorpay that every cancellation takes first, so a refund from Razorpay's dashboard that nobody had written down counts as an earlier one.
- A cancellation that stopped once the money had gone is finished by the next press or by the job (ADR 0191). That run writes nothing here, or the cancellation's own refund would read as an earlier one.
- What is still to go of a refund that the bank failed isn't in it (`wentBack`, by `failedRefunds`, `lib/refund-work.ts`; ADR 0199). The look before the cancellation finds one that nobody knew of. A press that Medusa refused can have written the amount before the bank failed that refund, and the next press then writes nought, which reads as none.
- An order without an earlier refund gets nothing written, so an ordinary Cancel order does no more work than before. One with refunds is read once more after the look.
- It is what the order's payments gave back by themselves: what was marked as paid of an order paid online isn't in it (`givenBack`, beside `leftToGiveBack` in `lib/order-view.ts`).
- The order view answers it as `refund_earlier_paise`, for a cancelled order alone, and the cancelled email's data has it as `earlier_paise`. The words are in one place for both (`refundSinceSentence` and `refundSinceLine`, `packages/shared/src/order.ts`).

### Tests

- `refunds.spec.ts` has it on the booted backend: the email's subject, preview line and both parts, and what the page gets, when the rest goes at once, when Razorpay refuses it and the job sends it later, when the dashboard had made the refund, of a part and of everything, when the bank had failed one, when the cancellation stopped halfway, and in cash.
- `order.test.ts` in `packages/shared` has the words of each state, and the storefront's `order.test.ts` the page's.
- An order that was cancelled before this, and an email whose data is from before it, keep the words of then: `refunds.spec.ts` and `order-emails.unit.spec.tsx`.
- Two old cases changed the words that they expect of the cancelled email: "leaves the rest of one refunded in part …" of `refunds.spec.ts`, and "adds up on the page and in the email when the order was edited …" of `money-together.spec.ts`.
- Tried on 26 December 2026 in Razorpay's Test Mode, on three orders paid in Razorpay's own window. Of two, ₹250 was refunded and then the order cancelled. The rest of the first went at once. The second's was asked for with more than was paid, so Razorpay itself refused it: the page said so at 360 × 740 and 1280 × 800, and changed once the job had sent it. The third had been refunded in full straight at Razorpay before the press. Amazon took the three emails.

### Considered options

- Telling them apart by the refunds' own dates. Rejected: above.
- A column or a table of its own. Rejected: words alone hang on it, and the order's metadata already holds the phone confirmation (ADR 0141) that Create shipment writes.

### Consequences

- The words say of a refund that the bank failed that it has started, and the page lists it so, while it waits for the operator's Send it again. The operator is told each day until they press, and the shopper gets no second email (ADR 0199). Words of its own would need a field in the order view and in the email's data.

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
