---
status: accepted
---

# Every tab finds the order

A browser keeps one bag, the one that its cookie names, and a shopper can have the checkout open in several tabs. Once one of them opens the bag's order, the cookie goes, and the other tabs know nothing of it. On 25 December 2026 the owner asked that every tab finds the order.

## Pay in another tab

- **A page of the checkout carries its own bag's id**, the bag that it was drawn from, in its form beside the total. The cookie names the bag that the browser holds now.
- **When the two differ, a press looks first at what became of the page's own bag.** Its order opens, at Pay and at Place order. A payment for it that is there, with no order made of it yet, is settled as ADR 0196 has it, and the shopper reads their order or "We're confirming your payment". This comes before the address, the security check and the limits.
- **Such a page never pays for the bag that the browser holds now.** When its own bag made no order, it says "Your bag has changed. Go back to your bag and check it." The store then draws it again as the page of the bag of now, with that one's pieces and total, and the next press is for that one. When the browser holds no bag either, or one that is an order by now, it goes to the bag's page. The start of a payment is asked for the page's own bag alone.
- **Opening an order forgets that order's bag alone.** A bag filled since stays, as it does on the payment-confirming page (ADR 0138). The header is drawn again with the order's page, since it still says what the older bag held.
- **Only the bag's own customer hears what became of it.** Anyone else gets the answer for a bag that doesn't exist: the same status and words, after the same one read (ADR 0098). The storefront takes the two for one thing as well, so the page says the same for both. A text that can't be a bag's id is asked about nowhere, and reads the same.
- **An order counts once it is made.** Medusa saves an order before it takes the payment, and deletes it when that fails (ADR 0167). So the store waits until nobody is making the bag's order before it says what came of it: the order, or the payment that is still there. The press waits with it, for 15 seconds at the most, as it does for a bag that another press has.
- While nobody can say what became of the bag, the press ends on the checkout's error page, which says that it can't tell whether the order is placed, and what to do.

How it is built: `GET /store/carts/:id/order` answers `order`, or `paid_attempt` while a payment is there without one, in the shared `BagOrderResponse`. It starts, settles and tells nothing. It looks for the order under the bag's lock and the lock of its making, for the moment of that read, and answers 409 when they stay held for two seconds. The rule of every cart's route stands before it. `pressed()` in `lib/actions/checkout.ts` asks it only when the form's bag isn't the browser's, so any other press costs what it did. `clearCartId` is told which bag became an order.

`whose-cart.spec.ts` compares the whole answer that another account and a visitor get for a shopper's bag, before and after it is an order, with the one for a bag that doesn't exist. `paid-unheard.spec.ts` has an order that the confirm made, one that Razorpay's event made, a payment that is there without an order, and a bag whose order is being made and then undone. `second-tab.spec.ts` has the tabs in a browser: one where Pay was pressed before, one that was only open, a newer bag that stays in the header, and a page whose bag made no order or isn't the shopper's. Each failed first. The part about anyone else went red on a copy without the customer's check, and the header's on a copy that doesn't draw it again.

On a store with the real Razorpay in test mode, 26 December 2026, three tabs stood on one checkout. Razorpay's own window had been open and closed in the second, and the third was only open. The first paid, read AK-1001 and began a new bag. Then Pay in the other two opened AK-1001, 1.5 and 1.6 s after the press, with "Bag, 1 piece" in the header. Razorpay had one order and one payment, and the new bag was still a bag. Asked 300 times about each, the backend took another account 15 ms for a shopper's bag and 15 ms for one that doesn't exist.

Considered:

- The start of a payment asked about the older bag, as a press does for a bag that its own twin ordered. Rejected: a start that finds a bag still open begins a payment for it.
- The last order's id in a cookie, which every tab reads. Rejected: a page is about its own bag, and the last order needn't be that one's.
- The page left as it was once it says that the bag has changed. Rejected: it would go on showing the pieces and the total of a bag that this browser holds no more.

The bag's id is in the page now, where only the cookie had it, and that cookie is closed to scripts. The id opens nothing by itself: a bag with a customer answers that customer's session alone (ADR 0098), and no script reads a session.

## Once the payment window is gone

A shopper closes Razorpay's window in one tab after they paid in another, or while the bank still has them. That tab can't tell whether they paid. On 25 December 2026 the owner decided that the page asks the store before it says anything, and what it says then.

- **An order opens.** So does one that another press made of the bag, such as a cash order in another tab.
- **A payment with no order yet goes to the payment-confirming page** (ADR 0138), and Back never shows its checkout with Pay again. So does one that goes back for a reason that isn't the shopper's, or since the bag was ordered in cash (ADR 0205). When it goes back since the bag changed, the checkout says so, as it does for a payment of its own window.
- **Only when nobody has paid does the page say that the window was closed**: "You closed the payment window. If you haven't paid in another tab, press Pay to open it again." It says the same while nobody can tell: Razorpay or the store is away, the storefront is starting again, the connection is gone, or the shopper was signed out meanwhile.
- **Until the store answers, Pay is turned off and says "Checking payment"**, as it does at Back (ADR 0196), and nothing stands under it. The focus goes to Pay as the window closes (ADR 0194), and from there on it is the shopper's. The pieces stay held and the hold bar counts on.
- **The page waits ten seconds at the most**, and then gives Pay back with the words above. An answer that comes later still opens the order. The browser sends the store one press or ask at a time, so a press of Pay before that answer waits for it, as "Opening the payment window.", and then goes on by itself. A hold that runs out meanwhile says so in its dialog, and "Try paying again" there presses Pay.
- **"Nothing is ordered" is said only where the store has checked it.** A window that didn't open has the page ask the same way. "The payment window didn't open, so nothing is ordered. Try again, or choose cash on delivery." stands once the store has answered that nobody has paid. While nobody can tell, the same words stand without "so nothing is ordered". So they do for a Pay that was sent before the page's script ran, since that page can't ask.

How it is built: `lookForPayment` in `lib/actions/checkout.ts` confirms the attempt with no fields, which settles it as a press does (ADR 0196). An attempt that is `settling` has a payment. One that is `expired` has lost its place or its hold, so what became of its bag is asked too, as above. The confirm's answer says `unread` when Razorpay couldn't be asked. The ask costs one confirm at each closing, and one read of Razorpay.

`closed-window.spec.ts` has these in a browser. Each failed first, or on a copy without its rule. `paid-unheard.spec.ts` has the confirm's `unread`. `finish-payment.test.ts` has the answers that no stand-in of the browser's gives, and `start-payment.test.ts` the Pay without a script. The cases that read the old words of a closed window, in `hold.spec.ts` and `addresses.spec.ts`, read the new ones.

On a store with the real Razorpay in test mode, 26 December 2026, Razorpay's own window was closed in one tab before anybody had paid. Pay read "Checking payment", and the store answered in 1.0 s. The words came with the focus on Pay, and Pay opened the window again for the same Razorpay order. Then a second tab paid in a window of its own and read AK-1001. The first tab's window was closed after that, and AK-1001 opened there 1.6 s later. Razorpay had one payment, and the bag one order.

Considered:

- The read of the bag's order, above, asked in place of the confirm. Rejected: it knows the payment that the bag still holds, and not one for a bag that has changed since. And it settles nothing, so the shopper would wait on another page for an order that can be made at once.
- The words at once, and the order when the answer comes. Rejected: the shopper would press Pay on them.
- Word from tab to tab in the browser. Rejected: it hears nothing of a payment on another device, or of one that came from the bank after its window had closed.

## A shopper who comes back

A browser that was closed before it showed the order still has the order's bag in its cookie, as when a shopper leaves at the bank. The bag's page then read "Your bag is empty", and nothing said that the order was placed.

- **The empty bag names the last order for a day:** "Your last order, AK-1042, is placed.", with "See your order", which opens the order's page. The checkout sends a shopper with nothing to pay for to the bag, so opening either one says it.
- **The store counts the day, from when the order was placed.** The cookie lives for 30 days. After the day the order is in Your orders, as ever.
- **Only the bag that the browser names is asked about.** A browser with an open bag, whatever is in it, reads nothing of an earlier order. Neither does one that the checkout took to its order, since it forgot the bag then. The link forgets nothing, so the words stay for the day once it was followed.
- **Only the shopper whose order it is reads of it.** The read of the bag's order and the read of the order each answer their own customer alone (ADRs 0098 and 0101). Another shopper in the same browser, and one whose order is another account's by now, read the empty bag as it always was. For a visitor who isn't signed in the store asks nothing. After Sign out the bag is forgotten, and Back asks the store for the page again.
- **An order that won't reach its shopper isn't called placed:** one that was cancelled, or whose parcel comes back. Its own page and its emails say what became of it.
- **Sign in keeps a bag that is an order of the shopper who signs in.** Until now it forgot the bag. A shopper whose session had ended, and who signed in from the checkout, then found the bag empty and no word of the order.
- **The page never waits long for it.** While the store can't say, or takes more than a second and a half, as while something else has the bag, the empty bag opens without the words, and the next visit has them. A read that fails is reported as `last_order_unread`.

How it is built: `readLastOrder` in `lib/data/order.ts` asks `GET /store/carts/:id/order` which order the cookie's bag became, and then reads that order as its page does. The bag's page asks it only when the browser has no open bag, so a bag with pieces costs what it did. `lastOrderSentence` in `lib/order.ts` holds the day and the words.

`last-order.spec.ts` has it in a browser: one closed on a paid bag, which comes back to the bag and to the checkout, follows the link, and comes back once more two days after the order; a new bag; a session that ended, and the sign-in after it; and another shopper, a visitor, and Back after Sign out. Each failed first. The end of the day went red on a copy that names the order for three days, and the part about another shopper on a copy where neither read checks its customer. `order.test.ts` beside `lib/data/order.ts` has the edges of the day, the stages, the reads that answer nobody, and the wait.

On a store with the real Razorpay in test mode, 26 December 2026, the checkout's page was closed at the demo bank before the payment, and the browser after it. The store heard nothing, and its own job made AK-1001 about three minutes later. Then the shopper came back: the bag and the checkout each said that AK-1001 is placed, and the link opened it. In the same browser another shopper, a visitor, and Back after Sign out read the empty bag alone, and so did the shopper once the order was two days old. The two reads took the backend 19 ms and 55 ms.

Considered:

- The order's id or its number in a cookie of its own. Rejected: it would tell whoever has the browser next of the order, and it would need a rule of its own for whose it is.
- The bag's page opens the order by itself. Rejected: the shopper asked for the bag, and couldn't reach it for a day.
- The number and the time in the answer of the bag's order, for one read fewer. Rejected: what an order's customer may read of it would then stand in two places, and few visits need it.
- The words for as long as the cookie lives. Rejected: weeks later they answer nothing that a shopper asks.
