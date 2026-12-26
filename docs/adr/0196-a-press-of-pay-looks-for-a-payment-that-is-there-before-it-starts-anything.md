---
status: accepted
---

# A press of Pay looks for a payment that is there before it starts anything

The store hears that a shopper paid from their browser, from Razorpay's event, or from its own job within two minutes. A browser that closed while its shopper was at the bank says nothing, and an event can be late or lost. On 25 December 2026 the owner asked that a press of Pay or Place order finds the payment by itself.

## What a press does first

- **It asks Razorpay about the bag's attempt before all else**: before the bag comes to today's prices, and before any new attempt, Razorpay order or cash order. Pay and Place order do the same (`lib/paid-bag.ts`).
- The attempt it asks about is the one whose payment session the bag holds. There is one at the most, and none on a first press, which then asks Razorpay nothing.
- **A payment that is there makes its order in that press**, through settle, as the browser's confirm would have. The answer is the attempt with its order, and the shopper reads their order. So a shopper who paid online and then presses Place order gets the online order, and no cash order beside it.
- Settle's own rules hold (ADRs 0137, 0190 and 0194). A payment made while the hold ran makes its order at the price that was paid, also once the hold is over. One that came later takes its pieces again.
- **A payment that can't be this bag's order goes back, and the press starts afresh.** An attempt is for exact pieces and an exact address. When the address changed since, the press itself has the payment sent back. When the pieces did, the bag has lost that attempt's payment session (ADR 0190), and the payment goes back at Razorpay's event or the job's next visit, as before.
- An attempt that nobody paid keeps its id and its deadline. A payment that failed, or that the bank hasn't answered yet, is no payment: a shopper may try again.

## The checkout of a bag that is paid for

- **The checkout asks as it opens, and never shows Pay for a payment that is there.** Its read, which brings the bag to today's prices (ADR 0194), looks for the payment at the same time when it is asked to (`POST /store/carts/:id/today?payment=true`), and answers the attempt beside the bag, as `paid_attempt`. The page then goes to the payment-confirming page (ADR 0138). So a shopper whose browser closed at the bank opens the checkout again, reads "We're confirming your payment", and then their order.
- **The read makes no order.** It tells the store's own event of a paid Razorpay order, as Razorpay's webhook does (ADR 0190), and what follows that event settles the attempt. The order is there a moment later, and not at the job's next visit.
- **The page waits a second for Razorpay at the most**, inside the second and a half that it has for the whole read. While Razorpay takes longer, or is away, it shows Pay, and the press finds the payment. The look goes on without the page, and tells the event what it finds.
- **The bag's own page doesn't ask.** It says nothing of a payment, and an order made while its shopper reads the bag would leave them with an empty one.
- **Back asks again.** Next shows a page that was left as it was then. A checkout whose payment window had opened is drawn by the store again at Back, and its button is turned off and says "Checking payment" until it is.
- **A press looks before it writes.** Pay and Place order read the bag the same way. A payment that is there is settled then and there, as the window's confirm settles one, and nothing is written: the bag refuses a new address once a piece of it has left the shop, and another total ends the payment, so either could come between a shopper and an order that is paid for. When the payment goes back since the bag had changed, the press goes on and starts afresh, with the address that was typed. When it goes back for another reason, the payment-confirming page says so.

## A payment that isn't an order yet

- Razorpay can refuse a capture, or go away between the look and the order. Then the answer says `paid`, with no order and nothing to open Razorpay's window with, and the storefront goes to the payment-confirming page (ADR 0138). It keeps the bag until there is an order.
- So does an attempt that is `settling`, since only a payment makes it that. Razorpay needn't be asked, and may be away.
- A settle that fails in a press is reported as `settle_failed`, and the job goes on with it. Its shopper reads that the payment is being confirmed, and not that it couldn't start.

## While Razorpay can't be asked

- **Place order is refused**, as `payment_unchecked`: "We can't check your last payment just now. Try again in a minute." Nothing is ordered. Only a bag with an attempt online that a payment could still settle meets this. Any other is ordered in cash as before.
- Pay answers as before: the attempt that is live, or a new one, which needs Razorpay too.

## While ordering is paused

- A pause stops new orders. A payment that is there was made for an order that began before, so a press opens it (ADR 0126). A bag that is an order already, such as one that Razorpay's event made, opens too: the start looks for its order before it looks at the pause.

## What it costs

- A press on a bag with an unpaid attempt asks Razorpay once more. One that finds a payment asks twice, since settle believes nobody and reads for itself. When Razorpay hangs, a press waits for as long as its client does, twice 10 seconds.
- The checkout asks Razorpay once as it opens, while the bag has an attempt that a payment could still settle. For any other bag it costs one query, beside the read's others, and no call. So does a press, before it writes. The page that a press draws again doesn't ask, since Razorpay's window waits for that page.

## What a case showed

- `paid-unheard.spec.ts` has each of these on the booted backend, for Pay and for Place order. Each failed first. That an unpaid attempt keeps its id and deadline held already: those cases go red on a copy that takes any answer of Razorpay's for a payment.
- `pay-online.spec.ts` and `confirming.spec.ts` have the shopper's side in a browser: the order that opens, the refusal's words, and the payment-confirming page.
- On the real Razorpay in test mode, 25 December 2026, six payments were made in its own window and the store told nothing. Pay again, Place order, and Pay once the hold was over each opened the one order, with one payment captured and no second Razorpay order. A bag whose address had changed had its payment sent back, and Pay started a new attempt. Two went through the storefront itself: the browser left at the bank, and at the next visit Pay opened the order for one and Place order for the other. With Razorpay cut off, Place order was refused and Pay answered the attempt it had. A press on an unpaid attempt answered in 0.6 s there.
- No old case changes.

The checkout's side came after it, the same day:

- `paid-unheard.spec.ts` has the read: a payment that is there, once the hold is over, while ordering is paused and while its order can't be made yet; a slow Razorpay and one that is away; and a bag that nobody paid for. `confirming.spec.ts` has the reload, Back, and the slow Razorpay in a browser.
- On the real Razorpay in test mode, 25 December 2026, four payments were made in its own window, and the store told nothing. Then the checkout was reloaded, or opened in a new tab. With the backend's connection to Razorpay open, both said "We're confirming your payment" and then opened the order, and neither showed Pay. The machine of the trial is far from Razorpay, and with no open connection an ask took it 1.3 s, longer than the page waits. Then Pay showed, the order was made a moment later by itself, and the press opened it. Each time there was one order, and Razorpay had one payment captured. The server stands in Mumbai, much nearer.

## Considered options

- Settle at each press, with no look before it. Rejected: settle takes the attempt's lock and the bag's, and an unpaid press would wait behind whatever has either.
- The look inside the start, under the bag's lock. Rejected: settle takes the attempt's lock first and the bag's second, and every caller keeps to that order (ADR 0192).
- Every open attempt of the bag asked about, not the one alone. Rejected: a payment on any other goes back whatever the press does, and each would cost a call to Razorpay.
- Pay refused too while Razorpay can't be asked. Rejected: a live attempt is answered with the Razorpay order that it had, and a new one can't start without Razorpay.
- The checkout's read settles the payment itself. Rejected: taking the money and making the order is more than a page may wait for, and a browser asks for a page as often as it likes.
- Pay's start asked at once when the checkout's read says paid. Rejected: when the address had changed after the payment, the start would go on with the address that the bag holds, and not with the one that was typed.
- The bag's own page asks too. Rejected, as above, and it opens as fast as before.
- A payment that the bank hasn't answered counted as paid. Rejected: an abandoned one stays like that for days, and its shopper couldn't try again.

## Consequences

- This adds to ADR 0137's start and ADR 0190's ways to hear of a payment, and changes one line of ADR 0137: the pause no longer comes before a bag that is an order.
- `paid` is on the answers of the start and of the checkout's read alone. The confirm and the read of an attempt say `settling` for a payment that is becoming an order.
- A checkout opened once the bag is an order still goes to the bag, which is empty, and which names that order for a day since ADR 0203.
