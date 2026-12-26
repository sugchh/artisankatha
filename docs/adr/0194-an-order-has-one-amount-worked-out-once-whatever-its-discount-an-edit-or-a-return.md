---
status: accepted
---

# An order has one amount, worked out once, whatever its discount, an edit or a return

On 23 December 2026 an agent bought odd bags on the booted backend: percentages with a fraction, two promotions at once, discounts on the delivery, prices with paise, orders edited and sent back piece by piece. It held the page, Razorpay, the courier, the invoice and the refunds against each other. Whole prices agreed to the paisa. Discounts did not:

- 12.5% off ₹1,199 left ₹1,148.125. The page said ₹1,148.13, the backend counted ₹1,148.12, and every press of Pay and Place order answered that the total had changed, for ever. One whole-rupee price in four did so at a percentage ending in a half, and at 10% with 5% on top.
- An automatic promotion on the delivery, which ADR 0117 names as allowed, stopped every order that paid for delivery. The checkout added up the pieces and the undiscounted ₹99, and the cart came to less.
- Of two shoppers who paid with the last use of a promotion, the second had no order and no refund for three days. So had one whose promotion the operator ended while they paid.
- An order of three pieces at 12.5% off, edited to one, gave back the full price of two: ₹1,998 where the shopper had paid ₹1,748.25 for them.
- The parts of an order given back in thirds came to a paisa too much. Razorpay refused the last, and a cash order's last credit note was never issued.
- An order's page read "Subtotal ₹0" over "Total paid ₹4,397" once its pieces had come back.
- One order that couldn't be shown shut the shopper's whole list of orders.

All of them were on `main`.

## The rule

What the shopper sees, what Razorpay is asked for, what the courier collects and what the invoice says are Medusa's one total of the order, rounded once. No page adds up what the backend has added up.

- **One rounding.** Medusa works a price that includes GST out through the tax, with 20 decimals, and half a paisa comes back as 1148.12499999999999999. The Store API sends a page the number nearest to it, 1148.125. `paiseOf` now rounds that number too, with the shared `toPaise`. A case holds the two against each other, and both against sums in whole numbers.
- **The bag's delivery is what the bag's own total adds to its pieces.** `deliveryOf` in the storefront reads the cart's total and gives a cart its delivery when it holds none, or one at an older price. From the first piece on, Medusa counts the delivery itself, through every change to the bag, with its promotions. The bag, the drawer, the checkout and the payment-confirming page all read the fee there. A bag that Pay was pressed for is only read: Medusa ends a payment whose bag comes to another total. Pay gives the delivery again as before, so a total that did move is said once, and the next press goes through. This replaces ADR 0081's fee from the price of the way to deliver; the sum from which it is free still comes from there.
- **The lines and the rows add up.** `orderAmounts` in the shared package makes an order's lines and sums from what its pieces cost: the order rounded once, as its payment was, and what the lines' own rounding leaves on the largest of them, as the invoice has it (ADR 0140).

## Which discounts Admin takes

Each kind works to the end or is refused where the operator saves it.

- **A percentage off the delivery** works, free delivery among them, by a code or automatic.
- **A fixed amount off the delivery is refused**, with words that name the percentage in its place. Medusa takes it off before GST whatever the promotion says: ₹50 off took ₹52.50, or ₹59 beside a piece at 18%, and ₹50 until the bag had an address, so the total moved as the shopper pressed Pay. One that was saved before this still works, with that one extra press. The operator can end it, make it smaller or change anything else about it. Making it bigger or starting it again is refused, as making a new one is. Medusa's hook on an update sees only what was saved, so this is checked before its route (`lib/delivery-discounts.ts`).
- **Two promotions together can leave nothing to pay**, such as ₹500 off and free delivery on a bag of ₹399. Neither of them is wrong, so Admin can't refuse it. Razorpay takes no order under ₹1, and a cash order of nought had no payment: no emails, a page that answered an error, and no parcel. The checkout says so in place of the ways to pay, before Pay, and the start refuses it (`nothing_to_pay`).

## The promotion that ends while a shopper pays

Pay holds the pieces and the total for ten minutes, and the total has the discount in it. A price that the operator raises meanwhile doesn't reach that shopper. A promotion does the same now, for the shopper who was paying as it went, and for nobody else. It goes when its last use does, its budget is spent, its campaign's days are over, or the operator switches it off or deletes it.

- **The start looks for itself.** Under the cart's lock, online and in cash, the backend has Medusa work the bag's promotions out again before it compares the total (`rework-promotions.ts`). One that has gone comes off the bag, the press is refused with `total_changed`, and the bag stays right. Until now that hung on the storefront's writes of the address and the delivery before each press. A press that the shopper's own live attempt answers changes nothing.
- **Kept for who paid in time.** The order is made at the price that was paid when the promotion went before the shopper's hold was over, and Razorpay made the payment before then, by its `created_at`. When the store hears of the payment doesn't matter. Medusa makes the order in a container whose promotion module lets such a use go, counts the others, and says so in the log (`lib/held-promotions.ts`).
- **Otherwise the money goes back.** No order is made at a price that is gone. The payment is refunded as `order_not_made`, with the words "We couldn't make your order", and not as `attempt_superseded`, which would name the shopper as the cause.
- **Cash keeps nothing.** Nothing waits between the press and the order. Of two presses for the last use, one makes the order, and the other reads that the total has changed.
- **A deleted promotion** ends as one that is switched off does. Medusa couldn't make an order of a bag that was linked to one, so the store takes that link off first. The discount stays on the lines.

How far can a limit be passed? By one order at most for each account that was paying at the moment the last use went, since an account has one hold at a time (ADR 0137). With twenty shoppers in Razorpay's window as the hundredth use of "the first 100" goes, that is 120. A limit on what each shopper may use is never passed: only the shopper's own order can have taken that use, so the second payment goes back.

After a crash, settle's next try follows the same rule, on whichever backend. It reads nothing that the dead one kept to itself: the hold's end comes from when the attempt was made, since settle moves `expires_at`, the payment's time from Razorpay, and the promotion's end from Medusa's rows. Medusa keeps no moment for a last use or a change in Admin, so the last write to the promotion, its campaign or its budget stands for it. It is never too early. A later write, such as a change to an ended promotion, can only send a payment back that the store heard of late.

## The bag that waited

Medusa writes a piece's price on the bag's line as the piece goes in, and keeps it there. A bag can wait for weeks, and the sale it was filled in, or the piece itself, can be gone by then.

- **`/bag` and `/checkout` show today's price as they open**, by the owner's decision of 24 December 2026, and so does the drawer after an add. The page asks `POST /store/carts/:id/today`, which brings a bag that nobody is paying for to today's prices, promotions and delivery, and answers it (`open-bag.ts`). It writes nothing while nothing moved. The page waits a second and a half for it at the most, and else shows the bag as it stands. The checkout has it look for a payment too, since ADR 0196. This is for the shopper's eyes. Pay's own look, the next one, is the rule, and it goes through at the total that the page showed.
- **Opening a page never ends a payment.** Medusa ends a payment whose bag comes to another total, so a bag with a hold that runs, in whatever tab, keeps its prices. After the hold it keeps them while Razorpay has a payment for it that the bank hasn't answered or that it holds, or can't say. The look and the write happen under the cart's lock, where a hold that Pay started meanwhile is seen. The page that waits for a payment asks for nothing here.
- **Beside a piece that the shop took off**, the page shows the others at today's price, and says of that one what it says today.
- **The start brings the bag to today's prices**, dearer or cheaper, beside its look at the promotions and under the same lock, online and in cash (`bring-bag-to-date.ts`). Medusa's own workflow writes them, and works the GST, the promotions and the delivery out from them. The press is refused with `total_changed`, once. The page's words and its summary name the new total, which the storefront reads after the refusal, and the next press goes through at it.
- **The hold keeps a price as it keeps a promotion.** A press that the shopper's own live attempt answers changes nothing. A payment made inside the hold makes its order at the price it was asked, whenever the store hears of it. One made after it goes back as `order_not_made` when the pieces cost more by then, and makes its order when they don't. It goes back as the same when a press after the hold had been refused with the new total: the store changed that bag, not the shopper, so it isn't one of the three that ADR 0195 counts.
- **A piece that the shop doesn't sell any more is refused** as one that sold out is, with `insufficient_inventory`, before anything is held: one that was unpublished, taken out of the shop's sales channel, deleted, or left without a price. So is the address that Pay writes first, since Medusa prices the bag again there. `/bag` names the piece and takes it out, and the rest can be ordered.
- **The words at the checkout** are the owner's, of 24 December 2026. For a piece that the shop took off, and for one that sold out: "A piece in your bag is no longer available. Go back to your bag to take it out, then order the rest." When some are left, but fewer than the bag has: "Your bag has changed. Go back to your bag and check it.", and `/bag` says how many. The backend's refusal carries which of the two it is (`details.reason`), and the second stands wherever it doesn't. "We don't have that many of this piece. Try a smaller number." stays where a number can be changed, on a piece's page and in the bag.
- **Inside a hold the piece stays the shopper's**: the payment makes the order, and the operator cancels it when the piece can't go. A payment made after the hold goes back, as for a piece that had gone. Medusa can make no order of a deleted piece, so its payment goes back at once, and another press for it is refused.

## An order that is edited

- **Each piece keeps the discount that the shopper paid it at.** Medusa keeps a line's discount as one amount, and leaves it whole on the pieces that stay. The store's own route for the number of pieces in an edit, in place of Medusa's, writes the part of the pieces that stay into the open edit. It works that out from the line as it was bought, the first version that Medusa keeps of it, whatever edits came since. So a piece that is added and taken out again leaves the order at what was paid, and its parcel can go. Medusa does its part itself for a piece that comes back in a return. Admin shows the right difference before the operator confirms, offers the right refund, and the courier, the invoice and the page follow.
- **Confirm works it out once more**, under the order's lock, before Medusa's own workflow. A backend that died between Medusa's write of the number and the store's of the discount leaves nothing that a confirm would keep.
- A fixed amount off the order is shared the same way: ₹100 off three pieces is ₹33.33 on each.
- A piece added to a line costs what the others do when the promotion is a percentage, as far as the promotion's maximum quantity goes. A fixed amount isn't given a second time. Nor is Buy X Get Y, whose free piece takes others to go with it, or a promotion that is given once in an order, since another line may have had it.
- **No edit moves a piece to another GST rate.** An added piece costs the full price once its discount is spent, which can lift what each costs past ₹2,625, where apparel goes from 5% to 18% (ADR 0117), while the order keeps the tax lines that it was placed with. Such a number is refused in words, at its route and again at Confirm, by the rates of the day the order was placed, and the shopper orders the other pieces in an order of their own (`lib/edited-gst.ts`).
- **No edit takes a cash order past ₹5,000**, at the same two places (ADR 0208).
- **No change of an order works its promotions out again.** Medusa does so on its switch "Carry over promotions", which Admin's claim and exchange forms have. With 20% off that had ended since, a piece of ₹800 that came back gave ₹400, and the page asked the shopper for ₹600. Switched on it is refused, on an edit and a return too (`lib/shut-routes.ts`).
- **The page names what an edit changed.** "Pieces taken out" is what was paid for pieces that are no longer in the order, over the total that was paid, with the refund under it. "Not paid yet" is what an added piece still costs. Until now that was passed off as a discount, which ADR 0192 names among its consequences.
- A line shows the pieces that were bought and what was paid for them, though some came back since. The refund says the rest.

## A refund is whole paise

Admin's Refund sends the amount rounded to paise, and the last part of an order is what its payment has left. A paisa that a rounding left isn't taken for a refund made before anything was owed (ADR 0191). What is owed beside pieces that aren't back yet is worked out first and rounded once, so the third that Admin names for a piece is what the store takes.

A refund that the store knows already is found by the amount that was typed too. Of two halves of ₹1,748.25 one is ₹874.13 and the other ₹874.12. When the bank failed the first, a press for ₹874.13 is for that one, though the payment has ₹874.12 left. Taken for the other half, it would go beside the first, which the store sends again by itself.

## An order that can't be shown

Your orders names it in its place, by its number, and says to message the store. The others show as ever. Such an order is one without an address, as a draft made in Admin leaves it, one edited to no pieces, or one with something that the page's contract refuses. The backend holds each order to that contract, and tells the operator (`order_unreadable`).

## A payment that goes back says so in view

"Your bag changed while you paid" stood under Pay, and at 1,280 by 900 px partly below the screen. The focus stays on Pay, as before. The words now scroll into view with it, as a warning notice, and describe Pay for a screen reader. Since ADR 0204 every answer under Pay and Place order comes into view.

## Considered options

- Round half a paisa in the storefront as the backend did. Rejected: the page only has the number that the API sends, and the shopper would read a total that is a paisa below the right one.
- A route of the store's own that works a bag's total out without writing its delivery. Rejected: it would do Medusa's promotions and tax a second time, and the two could part again.
- Give every order that comes to nought. Rejected: its invoice, its parcel and its way to pay would each need a rule of their own, for a bag that is as likely an operator's mistake.
- Refund every shopper who paid with a use that had gone. Rejected: one who paid in time paid the total that the store had held for them, and their pieces are there. A limit that must never be passed would need the uses held at Pay, as the pieces are.
- Let a use go for every payment that the store still takes, up to 72 hours late. Built first and rejected: one account used a code of one use for each customer nine times, by pressing Pay for nine bags and paying for them all at the end.
- Share a line's discount from what the last edit left. Built first and rejected: ₹100 off one piece stayed ₹100 on two and was halved as the second went out again, so an order paid at ₹1,499 came to ₹1,549, and its parcel was refused.
- Medusa's own "carry over promotions" for an edit (2.12 and later). Rejected: Admin has no switch for it on an edit. It works the promotions out afresh, so it gives a fixed amount whole to the pieces that stay, and nothing once the promotion has ended.

## Consequences

- Reading a bag asks Medusa for the cart's sums beside its delivery, at the same time. The first add of a bag writes the delivery too, one request more.
- Opening `/bag` or `/checkout` asks the backend one more thing at the bag's page and nothing more at the checkout, where the ask takes the place of the cart's read. A bag that nothing moved on is written nothing. A second or later piece's add asks once more, for the drawer.
- A price that moves while a page stands open shows at its next opening, and Pay says it before that. A page that Back shows again from the browser's memory is the one it was, but for a checkout whose payment window had opened (ADR 0196).
- A browser that fetches a page ahead of the shopper, as Chrome can from its address bar, has the bag as it stands, so nothing is written for a page that nobody may see.
- The start asks whether Medusa sells a piece, not the publish gate. A piece that is published and that the gate hides, such as one whose facts were emptied, can still be ordered from a bag that has it.
- An order that was edited before this release keeps the discount that Medusa left on it, until it is edited again.
- `POST /admin/order-edits/:id/items/item/:item_id` and `POST /admin/order-edits/:id/confirm` are the store's own files: look at them when Medusa is upgraded, with the two routes of ADR 0191.
- Until 25 December 2026 a new piece that Edit order added answered an error, and so did one on an exchange or a claim. ADR 0208 says what became of each.
- A promotion's budget isn't given back when its order is cancelled, which is Medusa's own rule.
