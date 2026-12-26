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
