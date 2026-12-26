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
