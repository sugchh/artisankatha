---
status: accepted
---

# Create shipment books the parcel with Shiprocket in steps that resume, from Admin's order page

Slice 65 in round 3. Until now Standard delivery ran on Medusa's `manual_manual` provider, so Admin's own Create fulfillment booked no courier, and the operator issued a GST invoice with a script (ADR 0140). Lesson 111 (ADR 0119) left the Shiprocket provider and setup-store's link to it for this slice, and Issue 54's last item said `manual_manual` books no courier. The old store booked every parcel through one press, Create shipment, in steps that resume, and the courier was told exactly what the invoice states. This store does the same, with the changes below.

## Where a parcel is booked from the Mac

- Shiprocket has no test mode, and the store's Shiprocket account is the old store's, whose orders are also `AK-<number>`. So on the Mac a parcel is booked on the tests' fake Shiprocket: the owner points `SHIPROCKET_API_BASE_URL` at it to try Create shipment, and the real account is only read, by setup-store's pickup check. Real bookings start when ordering opens (round 4). The owner chose this over a setting that books the real order and stops before the AWB.
- Outside production, Create shipment refuses before anything is written while `SHIPROCKET_API_BASE_URL` is empty: "This store books parcels with the real Shiprocket only in production. To try Create shipment here, point SHIPROCKET_API_BASE_URL at the fake Shiprocket." (`courierBookingRefusal` in `modules/logistics/shipping.ts`). The development `.env` holds the real API user for the delivery check, so without this rule a press in a development Admin would book a real courier and pay for it. Production refuses the fake's address already (ADR 0118), so there it books for real.

## The press

- `prepareShipmentWorkflow` (`workflows/logistics/prepare-shipment.ts`) runs under the lock `shipment:<order id>`, which `pressCreateShipment` (`lib/create-shipment.ts`) holds around it, with the lock of the order's refunds inside that one. A second press waits for the first. Cancel order takes the same two (ADR 0171).
- Its steps, in order: the plan (the order, its shipment rows and its fulfilments); the phone confirmation for cash on delivery; lesson 125's `issueInvoiceStep`, so the invoice exists before the parcel leaves; the shipment row opened; the booking decision, where a consignment of ₹50,000 or more (the issued invoice's total, tax and delivery included) stops to ask for the e-way bill number; Shiprocket's adhoc order, the AWB, the pickup and the label; then Medusa's own `createOrderFulfillmentWorkflow`, handed the booked shipment in its `additional_data`; and the fulfilment's id recorded on the row.
- The plan refuses, before anything is written, whatever can be known before the courier is called (ADR 0171 has more of it): a cancelled order; an order with no email or delivery address; and an order with a standing fulfilment no shipment row owns, one fulfilled in Admin on `manual_manual` before this lesson, whose pieces have left (`fulfilledOutside`).
- The adhoc order is built from the issued invoice (`courierOrderOf`): its number, each line's SKU, HSN, GST rate and price per unit with tax, delivery as `shipping_charges`, the delivery address as the billing one, and the parcel in centimetres and kilograms. Shiprocket's order id is `AK-<display id>`, and `AK-<display id>-2` for a parcel booked again after its fulfilment was cancelled, since Shiprocket makes one order for an id, ever.

## Resuming, and a lost answer

- The `shipment` row (the `logistics` module) keeps what a resume needs before the fulfilment exists: Shiprocket's order and shipment ids, the AWB, the label, the tracking page, the e-way bill number, the stage (`SHIPMENT_STAGES`, with `pickup_requested`, since Shiprocket refuses a second pickup request) and the last error. Each courier step stores its ids before the next can fail and is skipped on a resume (`advanceShipment` in `steps/courier-step.ts`), so a resume never takes a second invoice number, courier order or AWB.
- A step that fails stores which step and Shiprocket's words as `last_error`, and the press is refused with "<Step> failed: <Shiprocket's words>. Press Resume shipment to try again."
- Shiprocket refuses a second AWB or pickup, so a call that succeeded but whose answer was lost is refused when repeated. A refused courier step then looks the order up under the row's reference (`findOrder`), and takes the AWB or pickup it finds. An order id that it has had it doesn't refuse, as this record said until 23 December 2026: it answers with the order it has. So the step that creates the order looks before it asks, and takes the order there only when it is this booking (ADR 0171). The label has no recovery, since a label can be drawn again.
- Nothing before the fulfilment is compensated: the invoice keeps its number, the confirmation is a fact, and a courier booking is never rolled back. When the fulfilment itself fails, Medusa's rollback cancels the courier through the provider, and the shipment's row is then ended. The order's lines and the shelf are written after it, by the store, and undo nothing (ADR 0171). The steps after the fulfilment go on through a failure, because compensating the fulfilment would cancel its Shiprocket order.
- After a cancelled fulfilment the next press books a new row. A shipment the courier returned to origin offers no press.

## The Shiprocket provider, and Standard delivery moved in place

- `shiprocket_shiprocket` (`modules/shiprocket/service.ts`) returns the booked shipment it is handed as the fulfilment's data and its one label, the AWB as the tracking number. It refuses a fulfilment nothing booked, so Admin's own Create fulfillment says "A Shiprocket fulfilment is created by Create shipment in the order's Order operations section, which books the courier first". It refuses a label or tracking address that isn't a web address, so a forged one can't become a link in Admin or stop the order's page. Cancelling the fulfilment cancels Shiprocket's order. It prices nothing: Standard delivery keeps Medusa's flat prices (ADR 0007).
- Medusa 2.23.1 lets a shipping option change its provider once the stock location is linked to the new one. So one setup-store run links the warehouse to Shiprocket and moves the existing Standard delivery option in place: the same id, prices and rules. An order's shipping method names the option, not the provider, so the orders placed before this lesson ship through Shiprocket too. `--check` names both moves first.
- `manual_manual` is no longer registered. Medusa keeps its row and turns it off at boot. A fulfilment made on it before this lesson keeps it; those that exist are shipped, and a shipped fulfilment can't be cancelled anyway.

## The pickup check

- The business record names the courier's pickup location, `"Para, Purulia"`. `setup-store --check` reads Shiprocket's pickup locations and compares that one with the warehouse: the PIN, the state by its code (Shiprocket writes the name) and the address line, case and a trailing full stop aside (`modules/shiprocket/pickup.ts`). A missing location or each field that differs is an item naming Shiprocket's panel page. Only `--check` reads Shiprocket, and nothing writes to it.

## Order operations in Admin

- A widget on Admin's order page (`admin/widgets/order-operations.tsx`) shows what the order has: how it was paid, each Razorpay refund with its status read from Razorpay, the delivery promise, the phone confirmation, the invoice with Download invoice, the shipment's stage and reference while its steps are unfinished, then the AWB, the label and the tracking page. Its one read is `GET /admin/orders/:id/shipments` (`lib/order-operations.ts`), which also says what a press would do: create, resume, or nothing.
- Create shipment or Resume shipment opens Medusa's FocusModal with the parcel as packed (summed from the pieces' measures), the e-way bill number when needed, and "Confirmed by phone" for an unconfirmed cash order. It is a form: Enter presses Create shipment, and each problem shows under its field. A press with no connection fails at once and sends nothing (ADR 0113's mutation). The widget reads again when Medusa's own actions change the order.
- `GET /admin/orders/:id/documents/:kind` serves the invoice inline, drawn by lesson 125's PDF on the dashboard's own session. A credit note answers 404 until slice 67.
- The old store's Cancel stays pressable while a press waits, so the operator can close the dialog; the press still finishes. The store's other drawers turn Cancel off while they save.

## Cash on delivery

- A cash order ships only once "Confirmed by phone" is ticked; the tick is written once to the order's metadata as `cod_confirmed_at`, and a resume doesn't ask again.
- When Medusa marks a cash order's fulfilment delivered, `subscribers/capture-cod-on-delivery.ts` captures its payment once. A prepaid payment is Razorpay's and never touched. The operator's UPI refund of a delivered cash order is recorded with its UTR (lesson 95).

## The shopper's order page

- The order view reads the shipment and its fulfilment: the order is packed with a date when the parcel is booked, on its way when it is shipped, and at the door when it is delivered. "Track the parcel" and the AWB show under On its way from the moment the parcel is booked, as DESIGN.md's order timeline says. An order fulfilled before this lesson shows its fulfilment's dates as it did.

## The old tests

- Brought whole: `shipping.unit.spec.ts`, `courier-step.unit.spec.ts`, the provider's `service.unit.spec.ts` (its price cases became one: the provider prices nothing), the admin `order-operations.unit.spec.ts` (two cases name problems by field), the shared `order-operations.test.ts`, `http/shipment.spec.ts` and `tests/e2e/admin/order-operations.spec.ts`.
- The waiting slice 65 cases run: Shiprocket's client (16), the recorded refunds' read (4), setup-store (3), the cash capture and the UPI refund (2), the account's UPI refund, the pickup's name in the business record and the env check, the operator's IST clock, and the order page's parcel (4).
- Waiting: the courier's scans and the webhook (slice 66): the client's tracking cases, the row's last status and the widget's Courier status row. Credit notes (67): the document query's case. The Packer's journey (76).

## Consequences

- Every parcel leaves with an invoice issued before it, and the courier is told what the invoice states.
- A failed courier step costs nothing that succeeded; the operator presses Resume shipment.
- A development store books only on the fake, and a stray press there books nothing real.
- The lost-answer recovery took any live Shiprocket order under the reference, though the old store's orders share the account and the `AK-` prefix. ADR 0171 narrowed it.
- The lock is Redis's since ADR 0164, so it holds for every backend process.
