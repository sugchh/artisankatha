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
- **Razorpay itself is asked before an order paid online is booked**, by one read of its payment's refunds. The rows alone don't know of a refund that the operator made in Razorpay's dashboard, nor of a day that a restored dump lacks: an order that was cancelled that day read as paid, and its parcel left as Prepaid with nothing held for it. When Razorpay has given back more than the rows say, nothing is booked, the refund is written on the order as the follow-up job writes one (ADR 0170), and the next press goes by the rows. When Razorpay can't be asked, nothing is booked and the operator reads why. A refund that Razorpay failed leaves the store with more than the rows say, and stops nothing. A cash order asks Razorpay nothing.
- An order whose pieces were all refunded isn't shipped, though nought and nought add up. One that a promotion made free is.
- An order with a payment online of its own was paid online, whatever else it holds. Mark as paid writes the extra of an edit through Medusa's own provider, which alone means an old cash order (ADR 0008).

## Everything that can refuse comes before the first call to the courier

Create shipment believed the rows, and booked before it knew. With an edit left open in another tab, the courier was booked, Medusa refused the fulfilment, and its rollback cancelled the courier. Nothing on the shipment said so, and the next press answered "label ready" with the AWB of a cancelled courier.

- **The plan (`read-shipment-plan`) asks everything, from top to bottom and the cheapest first**, before the phone confirmation is kept, an invoice number is taken or anything is booked. Its comment has the list. New in it: a change of the order that is open, an invoice that couldn't be written, Razorpay's word, and whether Shiprocket still has the courier of a first press.
- **A change that the operator left open stops the press**, whichever it is: an edit, a return, a claim, an exchange or a transfer. Medusa writes a parcel's fulfilment as a change of its own, and takes no second one beside it. It is asked once more between the booking and the fulfilment. One opened meanwhile stops the press there, with the courier kept, and Resume goes on with it.
- **Create shipment holds the order's refunds' lock beside its parcel's** (`lib/create-shipment.ts`), since a refund has a change of the order open for a moment, and changes what the store holds. A Refund pressed meanwhile waits 5 seconds and then says that nothing was done.
- **Whatever undoes a booking leaves the row saying so.** When the fulfilment fails for another reason, Medusa's rollback cancels the courier, and the step before it then asks Shiprocket and ends the row. A backend that died in between, or a cancellation in Shiprocket's panel, leaves a row that looks alive: so Resume asks Shiprocket first whether it lists the order as cancelled, and books a new one if it does. An order that Shiprocket doesn't list at all isn't taken for cancelled.

## An address corrected in Admin

- An AWB that fails is a reason to look at the address. The operator corrected it and pressed Resume, and the courier went to the old one. **A shipment that was booked for another address than the order's is over**, as one of an edited order is: it is cancelled at Shiprocket, and the parcel is booked afresh. The row keeps the address it was booked for as a hash (`address_key`).
- The invoice names where the goods go, so it is replaced too. When it can't be, of an earlier month or answered by a credit note, it stands with the address of then if the state is the same: its place of supply and its tax are right. In another state the press is refused.
- **An address that crosses the state line that the order's GST was charged by is refused**, in words, until it is back. ADR 0117 charges CGST and SGST inside the warehouse's state and IGST outside it, by the address of the payment. ADR 0140 has the invoice state the tax lines that the order charged, never worked out again, with the place of supply from the delivery address. After such a correction those two can't both be on one invoice. The operator puts the address back, or cancels the order and has the shopper order again.

## Cancel order beside Create shipment

Pressed in the same second, both went through. Medusa cancels an order that has no fulfilment, and a parcel that is being booked has none yet. The order was cancelled, and the courier came for the parcel, to collect ₹2,998 for it. A Create shipment that had stopped halfway left the same behind with no second press at all: the courier was booked, Medusa knew of none, and Cancel order said nothing.

- **One of the two runs at a time**, under the lock that Create shipment had already (`shipment:<order id>`). The second waits for the first, and reads what it left. After a parcel was booked, Cancel order is refused in Medusa's words, and the operator cancels the fulfilment first, which cancels the courier. After a cancellation, Create shipment is refused and books nothing. A Cancel order that has waited for 30 seconds cancels nothing, and says why.
- A booking whose answer was lost stands at Shiprocket with no id on its row. Cancel order, and a press that books anew, look it up under its reference, and cancel it when it says what the order's invoice says.
- **Cancel order cancels a courier that no fulfilment stands for**, at Shiprocket and before anything else of the order is touched. While Shiprocket can't or won't, nothing is cancelled and no money goes back, and the operator reads so. An order that is cancelled in Shiprocket's panel meanwhile lets the next press through.
- The locks that one run holds beside each other are taken in one order, which `lib/locks.ts` has: an order's parcel, its refunds, its attempt, the cart, the pieces, its payment, its tax documents.

## A cash order edited before its parcel

- Medusa cancels the payment that the order was placed with, and asks for the whole new total in a payment collection without a payment. Until its parcel the order's page, its emails and the invoice go by the order's own total. They went on showing the cancelled payment's.
- Create shipment opens the payment that the courier's cash is recorded on, with the store's cash provider, at what the order has outstanding. The delivery then records it, as for any cash order. Until now every such delivery failed as `cod_capture_failed`, each hour, until somebody pressed Mark as paid.
- **An invoice that the order has outgrown is replaced.** An edit can come after the invoice: when the first press failed at the courier, or when the parcel was cancelled for the edit. No piece has left by then. So the invoice is cancelled under its number, which the GST register lists, as that of a cancelled order is (ADR 0144), and a new one is issued. An invoice is outgrown when its amount less its credit notes, its way to pay, its pieces or its delivery address are no longer the order's.
- The courier order that was made from it is cancelled at Shiprocket, and the parcel is booked afresh as `AK-<number>-2`, since Shiprocket refuses a number it has had.
- Two invoices can't be replaced: one of an earlier month, which that month's return may report already, and one that a credit note answers. The press is refused, and says to cancel the order and have the shopper order again.
- An e-way bill is made from one invoice. A number typed on the press that replaces the invoice is left out, and the press stops for a new one, as the first did.
- **The delivery of an order whose dearest-taxed piece was taken out** was charged at a rate that no piece of the parcel has, and Create shipment answered 500 at every press. Delivery takes the highest rate among the pieces it carries (ADR 0117), so its invoice line takes that of the pieces that are left. What the shopper paid for it stays. It is the one rate on an invoice that isn't the order's own tax line, and only for a piece that an edit took out whole.
- This replaces "An order has one invoice" of ADR 0140: an order has one **issued** invoice, beside those that were replaced. The unique index on the order says so, by a migration that only loosens it, so the release before runs on the new database.

## Money given back before the invoice

- An order paid online of which a part went back before its parcel couldn't be shipped at all: its lines no longer added up to its total. Its invoice now states what the order comes to. What went back comes off the pieces first, in proportion, and then off the delivery, which is where the credit note of a refund after the invoice would take it from, so the register says the same of both.
- **A refund that the invoice left out gets no credit note.** Such a note took the tax back a second time: of two pieces edited to one, refunded and then shipped, the register showed no sale at all. The refund's time doesn't tell, since a refund can end just after an invoice that left it out. The amounts do. What the shopper had paid beyond the invoice by the time of it is the money it left out, and the oldest refunds gave it back. A refund that gave back more than that is credited for the rest.
- Money paid after the invoice is the courier's cash for it, or a piece that an edit added once the parcel had gone, which no invoice states. A refund then is of the pieces that had come back first, which the invoice has and a note credits, and after them of the money that nothing was invoiced for.
- **A refund before anything has left gets no credit note while the next press of Create shipment replaces the invoice**: the first press had failed, or the parcel was cancelled for the edit. The note was laid over every piece, the one taken out and the one that stayed, and an invoice that a note answers can't be replaced: it went on naming a piece that wasn't in the parcel. Once the invoice's month is over it can't be replaced either, and the note is issued by the job in the refund's first three days, or by `tax-corrections`.

## Admin's buttons

- **Capture payment, Mark as paid and Check status run under the lock that the store's own captures hold** (`lib/admin-payments.ts`). Medusa looks for the order's transaction and then writes it, with no lock and no unique index between two that look at once. Beside a delivery, 16 of 120 tries wrote the cash twice, and Admin then offered the whole order to the shopper as a refund. With the lock, none of 120 did. Two presses of Mark as paid at once made two payments. The buttons are Medusa's routes, run by a route of the store's own at the same address, which waits until Medusa's has finished. A middleware would let go of the lock when the browser hangs up.
- **Admin records no cash before the parcel is delivered**: the owner's "Block until delivered". The refusal says that the store records it by itself at the delivery, and that a shopper who wants to pay before that has the order cancelled and orders again online. Mark as paid on a cash order edited before its parcel leads to the same place, and is refused alike.
- A parcel that came back to origin never was delivered, whatever a scan said before it. Of an order with two parcels, one delivered is enough: the courier collects the whole invoice with it, and the store's own capture records the whole at that delivery.
- After the delivery both buttons work as they did. That is the guide's way when the store couldn't record the cash, and for the rest of an order after a return. An order paid online keeps Mark as paid at any time, for the extra of an edit that the shopper paid by UPI, and so does one made in Admin. The store tells a cash order by a payment of its own cash provider.
- `undo-capture` takes back what an order records as paid and nobody paid: a payment written down twice before this release, or the cash of a parcel that a scan had said delivered and that came back. It moves no money, and refuses an order whose parcel was delivered.

## A parcel on its way

- **One run at a time moves an order's parcel**, under the lock of Create shipment and Cancel order: a scan of the courier, Mark as shipped and Mark as delivered. Medusa writes the order's lines anew for each, with nothing between two that read at once. A Mark as delivered pressed as the Delivered came in wrote each line twice, and a cash order of ₹2,998 then came to ₹5,996. Admin's two buttons are Medusa's routes, run by a route of the store's own at the same address, as the buttons above.
- **A scan waits on its shipment until the store has taken it** (`scans_waiting`, `lib/courier-scans.ts`). Shiprocket tells of a scan once, whatever the store answers, and Medusa refuses to write a parcel's leaving or arrival beside a change that is open. So a parcel that was delivered while an edit stood open never was, for the store, and its cash was never recorded. The follow-up job takes such a scan within five minutes of the change's end, and one that failed for another reason once an hour for three days. The operator is told once, and once more if the store gives it up.
- **An order that is changed once its parcel is booked is told to the operator**, as `parcel_outgrown`: how many pieces the courier has, what it collects, that it goes to the address of before, and how many pieces no parcel will take. Medusa lets both changes through, and the store can't know which side is to follow. A press of Create shipment for pieces added since is refused, where it answered as if it had booked them.
- Mark as shipped keeps the parcel's own tracking page and label when Admin's form has none. The form sends "#" for a link that nobody typed, and Medusa puts it in place of the parcel's own: the shipped email failed, and the shopper's page refused the order.
- Pieces that were sent and still read as reserved, since the backend died between the two, are let go by the next scan or press.

## What comes back

- **An unpaid return that is received in two goes gets a credit note for each.** Medusa keeps one return, and a note answered it by its id, so the second go was never credited. Medusa also writes the pieces of the last go over those of the goes before (2.23.1), so the pieces are added up from the order's own changes, one for each go. A later go is answered by the return's id with how many of its pieces were in by then.
- **A parcel that comes back to origin after a scan had said delivered is told to the operator**, as `delivered_then_returned`. At the first scan the store recorded cash that nobody paid, and Admin then offers it to the shopper. The store undoes nothing by itself: only the operator can find out which scan was wrong.

## Another's order at Shiprocket

- A press whose booking is refused looks up its number at Shiprocket, for a booking whose answer was lost (ADR 0141). It took whatever live order stood there. The account also holds the old store's orders, numbered alike, and a database brought back from a backup gives numbers out again (ADR 0163), so a parcel could leave under another buyer's address and amount (Issue 301).
- The order there is taken only when its way to pay, its total, its PIN code, and its buyer's name and phone are this booking's, all five. Of the first three alone, a number given out again after a restore took another shopper's parcel for this one's, and this one's never left. A shopper whose order a restore lost orders the same again, and only the minute it was placed tells the two apart. So that must be this order's too, when Shiprocket gives it in a writing that the store knows. The order's own id would name it for ever, but nothing says that a field for it comes back in Shiprocket's list. Otherwise the press is refused and names the other order, and the next press books this one under the next number.
- The field names of Shiprocket's list (`payment_method`, `total`, `customer_pincode`, `customer_name`, `customer_phone`, `channel_created_at`) are from its published examples, and no real order was read. If one is missing in a real answer, a lost booking is refused rather than taken, which costs a second number and an order at Shiprocket with no AWB. The first real parcel shows them.

## Considered options

- Cancel order refused at once when a shipment is being created, or the other way round. Rejected: the first may fail a second later, and the operator would press again anyway.
- Cancel order refused while a courier is booked with no fulfilment. Rejected: Admin has no button that cancels such a booking, so the operator would have to know Shiprocket's panel.
- Ship a cash order that the store already holds the money of as Prepaid. Rejected: its invoice, its page and its emails say cash on delivery, and the owner's decision leaves no way into that state.
- Refuse Resume for an edited order, and no more. Rejected: the only way on would be to cancel the order, for an edit that the shopper asked for.
- A credit note in place of a new invoice. Rejected: it can't make an invoice larger, and the shopper would keep an invoice of an amount they never paid.
- An invoice of the whole order and a credit note for what had gone back before it. Rejected: the shopper's invoice would state a price that wasn't charged.
- A credit note for no refund that is older than its invoice. Rejected: a refund that Medusa finishes just after the invoice was read would be credited though the invoice left it out.
- Ask for everything again after the booking, and cancel the courier when something has changed. Rejected: it books couriers to cancel them.
- Work the tax out again when the address crosses the state line. Rejected for now: the shopper's total would stay the same, and the rate is one, but the order's own tax lines would say another tax than its invoice, against ADR 0140. Whether the store may state the same amount as IGST, or as CGST and SGST, because the address changed before the goods left, is the accountant's to say.
- Refuse an edit or an address in Admin once the parcel is booked. Rejected: an address is right to correct once the operator has called the courier, and an edit once the shopper has agreed to it. Medusa has no hook for either, so each would need a route of the store's own.
- Ask Shiprocket's tracking for every parcel every few hours, in place of keeping the scans. Rejected here: it would find lost webhooks too, and is a change of its own.
- A unique index on Medusa's transactions. Rejected: the table is Medusa's, and its next migration could fail on it.

## Consequences

- Two old cases captured cash through Admin before any delivery, to have something to refund: `cash-order.spec.ts`, "records the operator's UPI transfer by its UTR alone, and refuses any other note", and `order-view.spec.ts`, "keeps the total at what was charged, and names each refund with its day". They now record it as the store does at a delivery. What they are about is as it was.
- A cash order can't be paid before its parcel. Medusa's own Edit order still changes an order whose parcel is on its way: the courier goes on collecting what it was booked for, the order's page says that amount, and the operator is told.
- A refund made before the edit that it was for comes off the order twice in Medusa's sums, so Create shipment refuses the order. The guide says to edit first.
- An order paid online with something still owed shows what was paid as its total, and the rest as a discount, until it is paid. It isn't shipped meanwhile.
- An order paid online can't be shipped while Razorpay is away. Its other presses can't either.
- The migration adds two nullable columns to the shipments, so the release before runs on the new database. It doesn't take the scans that wait: Mark as delivered covers them, as before.
- The accountant should see one register with a replaced invoice, one invoice that a refund had lowered, and one whose delivery took the rate of the pieces that an edit had left. They should also say what the store does with an order whose address crosses the state line before its parcel.
