---
status: accepted
---

# What the courier collects and what the store holds add up to what the order comes to

An order can be edited, refunded, captured and marked as paid in Admin, and Create shipment read none of it but the total. A cross-check of the payments on 23 December 2026 ran each of these courses on the booted backend, and found that the parcel then asked for another amount than the shopper was told. A cash order that already read as paid was collected again at the door. An order paid online whose edit added a piece left as Prepaid with ₹1,499 owed, and one whose extra was marked as paid was collected again in full. A cash order edited between a failed press and Resume sent the courier for the old amount. An order that was refunded in full still shipped.

The owner asked for every payment bug to be fixed, and decided one of these the same day, "Block until delivered": Admin takes no Capture payment on a cash order until its parcel is delivered.

## The rule

- **What the parcel collects, plus what the store holds for the order, is what the order comes to.** It is said once, in `lib/parcel-money.ts`. The courier collects the whole of a cash order's invoice, and nothing of an order paid online. The store holds what was captured of the payments that paid for the order (ADR 0168), less what went back. The order comes to Medusa's own total: its pieces and its delivery, less the credit lines of refunds that nothing was owed for.
- What the store holds is read from the payments' own captures and refunds, not from the order's transactions, which a crash can leave one short. A refund that is still `pending` may have gone, so it counts as gone. What a cancelled order owes its shopper is counted the other way round (ADR 0170): there a refund that may not have gone is still to give. When it is only such a refund that parts the two sums, the press says so and to try again once the store knows, usually within 15 minutes. A paisa between the two is a rounding, since Medusa keeps the fractions that a discount leaves.
- Create shipment and Resume shipment refuse an order of which it isn't true, with both amounts, before the phone confirmation is kept, an invoice number is taken or anything is booked. The rule is held once more to the invoice itself, right before the courier is booked, for an edit that comes while the press runs.
- An order whose pieces were all refunded isn't shipped, though nought and nought add up. One that a promotion made free is.
- An order with a payment online of its own was paid online, whatever else it holds. Mark as paid writes the extra of an edit through Medusa's own provider, which alone means an old cash order (ADR 0008).

## Cancel order beside Create shipment

Pressed in the same second, both went through. Medusa cancels an order that has no fulfilment, and a parcel that is being booked has none yet. The order was cancelled, and the courier came for the parcel, to collect ₹2,998 for it. A Create shipment that had stopped halfway left the same behind with no second press at all: the courier was booked, Medusa knew of none, and Cancel order said nothing.

- **One of the two runs at a time**, under the lock that Create shipment had already (`shipment:<order id>`). The second waits for the first, and reads what it left. After a parcel was booked, Cancel order is refused in Medusa's words, and the operator cancels the fulfilment first, which cancels the courier. After a cancellation, Create shipment is refused and books nothing. A Cancel order that has waited for 30 seconds cancels nothing, and says why.
- **Cancel order cancels a courier that no fulfilment stands for**, at Shiprocket and before anything else of the order is touched. While Shiprocket can't or won't, nothing is cancelled and no money goes back, and the operator reads so. An order that is cancelled in Shiprocket's panel meanwhile lets the next press through.
- The locks that one run holds beside each other are taken in one order, which `lib/locks.ts` has: an order's parcel, its refunds, its attempt, the cart, the pieces, its payment, its tax documents.

## A cash order edited before its parcel

- Medusa cancels the payment that the order was placed with, and asks for the whole new total in a payment collection without a payment. Until its parcel the order's page, its emails and the invoice go by the order's own total. They went on showing the cancelled payment's.
- Create shipment opens the payment that the courier's cash is recorded on, with the store's cash provider, at what the order has outstanding. The delivery then records it, as for any cash order. Until now every such delivery failed as `cod_capture_failed`, each hour, until somebody pressed Mark as paid.
- **An invoice that the order has outgrown is replaced.** An edit can come after the invoice: when the first press failed at the courier, or when the parcel was cancelled for the edit. No piece has left by then. So the invoice is cancelled under its number, which the GST register lists, as that of a cancelled order is (ADR 0144), and a new one is issued. An invoice is outgrown when its amount less its credit notes, its way to pay, or its pieces are no longer the order's.
- The courier order that was made from it is cancelled at Shiprocket, and the parcel is booked afresh as `AK-<number>-2`, since Shiprocket refuses a number it has had.
- Two invoices can't be replaced: one of an earlier month, which that month's return may report already, and one that a credit note answers. The press is refused, and says to cancel the order and have the shopper order again.
- This replaces "An order has one invoice" of ADR 0140: an order has one **issued** invoice, beside those that were replaced. The unique index on the order says so, by a migration that only loosens it, so the release before runs on the new database.

## Money given back before the invoice

- An order paid online of which a part went back before its parcel couldn't be shipped at all: its lines no longer added up to its total. Its invoice now states what the order comes to. What went back comes off the pieces first, in proportion, and then off the delivery, which is where the credit note of a refund after the invoice would take it from, so the register says the same of both.
- **A refund that the invoice left out gets no credit note.** Such a note took the tax back a second time: of two pieces edited to one, refunded and then shipped, the register showed no sale at all. The refund's time doesn't tell, since a refund can end just after an invoice that left it out. The amounts do. What the shopper paid beyond the invoice is the money it left out, and the oldest refunds gave it back. A refund that gave back more than that is credited for the rest.

## Admin's buttons

- **Capture payment, Mark as paid and Check status run under the lock that the store's own captures hold** (`lib/admin-payments.ts`). Medusa looks for the order's transaction and then writes it, with no lock and no unique index between two that look at once. Beside a delivery, 16 of 120 tries wrote the cash twice, and Admin then offered the whole order to the shopper as a refund. With the lock, none of 120 did. Two presses of Mark as paid at once made two payments. The buttons are Medusa's routes, run by a route of the store's own at the same address, which waits until Medusa's has finished. A middleware would let go of the lock when the browser hangs up.
- **Admin records no cash before the parcel is delivered**: the owner's "Block until delivered". The refusal says that the store records it by itself at the delivery, and that a shopper who wants to pay before that has the order cancelled and orders again online. Mark as paid on a cash order edited before its parcel leads to the same place, and is refused alike.
- A parcel that came back to origin never was delivered, whatever a scan said before it. Of an order with two parcels, one delivered is enough: the courier collects the whole invoice with it, and the store's own capture records the whole at that delivery.
- After the delivery both buttons work as they did. That is the guide's way when the store couldn't record the cash, and for the rest of an order after a return. An order paid online keeps Mark as paid at any time, for the extra of an edit that the shopper paid by UPI, and so does one made in Admin. The store tells a cash order by a payment of its own cash provider.
- `undo-capture` takes back what an order records as paid and nobody paid: a payment written down twice before this release, or the cash of a parcel that a scan had said delivered and that came back. It moves no money, and refuses an order whose parcel was delivered.

## What comes back

- **An unpaid return that is received in two goes gets a credit note for each.** Medusa keeps one return, and a note answered it by its id, so the second go was never credited. Medusa also writes the pieces of the last go over those of the goes before (2.23.1), so the pieces are added up from the order's own changes, one for each go. A later go is answered by the return's id with how many of its pieces were in by then.
- **A parcel that comes back to origin after a scan had said delivered is told to the operator**, as `delivered_then_returned`. At the first scan the store recorded cash that nobody paid, and Admin then offers it to the shopper. The store undoes nothing by itself: only the operator can find out which scan was wrong.

## Another's order at Shiprocket

- A press whose booking is refused looks up its number at Shiprocket, for a booking whose answer was lost (ADR 0141). It took whatever live order stood there. The account also holds the old store's orders, numbered alike, and a database brought back from a backup gives numbers out again (ADR 0163), so a parcel could leave under another buyer's address and amount (Issue 301).
- The order there is taken only when its way to pay, its total and its PIN code are this booking's, all three. Otherwise the press is refused and names the other order, and the next press books this one under the next number.
- The field names of Shiprocket's list (`payment_method`, `total`, `customer_pincode`) are from its published examples, and no real order was read. If one is missing in a real answer, a lost booking is refused rather than taken, which costs a second number and an order at Shiprocket with no AWB. The first real parcel shows them.

## Considered options

- Cancel order refused at once when a shipment is being created, or the other way round. Rejected: the first may fail a second later, and the operator would press again anyway.
- Cancel order refused while a courier is booked with no fulfilment. Rejected: Admin has no button that cancels such a booking, so the operator would have to know Shiprocket's panel.
- Ship a cash order that the store already holds the money of as Prepaid. Rejected: its invoice, its page and its emails say cash on delivery, and the owner's decision leaves no way into that state.
- Refuse Resume for an edited order, and no more. Rejected: the only way on would be to cancel the order, for an edit that the shopper asked for.
- A credit note in place of a new invoice. Rejected: it can't make an invoice larger, and the shopper would keep an invoice of an amount they never paid.
- An invoice of the whole order and a credit note for what had gone back before it. Rejected: the shopper's invoice would state a price that wasn't charged.
- A credit note for no refund that is older than its invoice. Rejected: a refund that Medusa finishes just after the invoice was read would be credited though the invoice left it out.
- A unique index on Medusa's transactions. Rejected: the table is Medusa's, and its next migration could fail on it.

## Consequences

- Two old cases captured cash through Admin before any delivery, to have something to refund: `cash-order.spec.ts`, "records the operator's UPI transfer by its UTR alone, and refuses any other note", and `order-view.spec.ts`, "keeps the total at what was charged, and names each refund with its day". They now record it as the store does at a delivery. What they are about is as it was.
- A cash order can't be paid before its parcel. Medusa's own Edit order still changes an order whose parcel is on its way: the courier goes on collecting what it was booked for, and the order's page says that amount.
- A refund made before the edit that it was for comes off the order twice in Medusa's sums, so Create shipment refuses the order. The guide says to edit first.
- An order paid online with something still owed shows what was paid as its total, and the rest as a discount, until it is paid. It isn't shipped meanwhile.
- The accountant should see one register with a replaced invoice and one invoice that a refund had lowered.
