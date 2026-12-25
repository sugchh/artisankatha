---
status: accepted
---

# A parcel the courier couldn't deliver reads as coming back to the store

When the courier can't deliver a parcel, it brings it back to the warehouse. The order went on reading "On its way" all the while, and after that too: the order's page gave the days of its arrival, asked for the cash at the door, and showed the courier's own label with the link to its page. A shopper waited at the door for a parcel that was gone, and one who had paid online read nothing of the money.

The owner decided the words on 25 December 2026: "Coming back to us", then "Came back to us", with "The courier couldn't deliver your parcel."

## Two more places where an order can stand

- **`returning`, from the courier's first scan of the way back.** It holds through the later scans, though the courier writes some of them as those of any parcel, such as "IN TRANSIT".
- **`returned`, once the warehouse has it:** Shiprocket's scan says so and its tracking read the same, as before (ADR 0143). The operator's Receive the parcel (ADR 0192) changes nothing here.
- A parcel that turned round and was delivered after all reads as delivered, by a scan or by the operator's Mark as delivered. One that a scan had said was delivered, and that then comes back, reads as coming back and then as back.
- **Of an order with several parcels, one says where the order stands:** a delivered one, or else one that is still on its way out, or else one that is coming back. The order is back once all of them are. The page takes its dates and the courier's link from that same parcel (`parcelOf`, `lib/order-view.ts`).
- Cancel order wins over both, as over every other.

## Which labels say that a parcel comes back

An exact list (`RETURN_LABELS`, `modules/logistics/tracking.ts`), and no word in a label is ever read for a hint. Shiprocket writes one status in several ways: its webhook sends the order's status in `current_status` and the shipment's in `shipment_status`, and its tracking read has spellings of its own. The list has each of them.

| Status                      | As Shiprocket writes it                                                                         | What its documents say                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| RTO Initiated               | `RTO INITIATED`                                                                                 | "is being returned to you"                              |
| RTO In Transit              | `RTO IN TRANSIT`, `RTO_IN_TRANSIT`, `RTO In-Transit`, `RTO IN INTRANSIT`                        | "is in transit back to you"                             |
| RTO NDR                     | `RTO NDR`, `RTO_NDR`                                                                            | "A delivery attempt on the return (RTO) journey failed" |
| RTO OFD                     | `RTO OFD`, `RTO_OFD`                                                                            | "is out for delivery back to you"                       |
| Reached back at seller city | `REACHED BACK AT SELLER CITY`, `REACHED_BACK_AT_SELLER_CITY`, `Reached Back At The Seller City` | "has reached your (the seller's) city"                  |
| RTO Delivered               | `RTO DELIVERED`                                                                                 | "has been delivered back to you"                        |
| RTO Acknowledged            | `RTO ACKNOWLEDGED`                                                                              | "You have acknowledged receipt" of the return           |

- They come from Shiprocket's pages [Tracking statuses](https://apidocs.shiprocket.in/guides/tracking-statuses.md) and [Webhooks](https://apidocs.shiprocket.in/guides/webhooks.md), and from the tables of statuses in its [API reference](https://apidocs.shiprocket.in/api/v1/openapi.yaml), all read on 25 December 2026. **No real parcel has shown them yet.** The store's account had no order to read on that day. The first parcel that really comes back confirms them, as ADR 0143 says of the others.
- "RTO DELIVERED" was known before. **"RTO ACKNOWLEDGED" now ends the shipment as it does,** once the tracking read confirms it. Shiprocket tells of a scan once, and an RTO DELIVERED that was lost would leave the parcel coming back for ever.
- **Left out:** "RTO REQUESTED", since a request is no scan, and the courier can still deliver; "RTO LOCK" and "RETURNED TO WAREHOUSE", which the documents don't explain; and the statuses that begin with "Return", which are of a return that the shopper sends. They are kept as the last status, and the stage stays.
- **The start of the way back isn't checked with Shiprocket's tracking read,** as Picked up isn't. It moves no money and no piece, and the next delivery takes it back. Only the end is checked, which opens Receive the parcel.

## When it turned round

- The shipment keeps the time of the first such scan (`returning_at`), since the next scan replaces the label. A scan that comes late counts too, though the last status never goes back in time.
- **Orders from before this record read right.** A shipment that ended returned to origin says so by its stage. One on its way back says so by its last label, and keeps that label's time once the next scan comes. When another label had already replaced it, nothing in the store knows that the parcel turned round, until it is back.

## What the shopper reads

- From `returning` on, the order's page, its confirmation and Your orders give no day, ask for no cash, and show neither the courier's label nor Track the parcel, whose page has the courier's words. The order view answers no `parcel` then, so no page can show it.
- The rest is a cancelled order's page: no steps, no "Order placed", no way to ask for a cancellation or a return, and the total reads "Total, cancelled".
- **In cash:** "You have nothing to pay." comes after the reason.
- **Paid online:** the refund comes after the reason. The operator starts it, so until then the page says "We'll refund ₹1,650 to the account you paid from.", with what is left of the payment, the delivery included. When a part went back before, the amount is what is still to come. Once all of it has gone, it says "We've started a refund of ₹1,650 back to the account you paid from. It should reach you within 5 to 7 working days." Each refund keeps its own line under the total.
- **"Your order is on its way" isn't sent late.** When the email couldn't go at first, neither the event's later tries nor the follow-up job sends it for a parcel that comes back.

## What the operator is told

- **An order paid online whose parcel is back and whose money isn't is told once a day** (`returned_not_refunded`), for as long as that is so. The follow-up job tells it, the first time within five minutes of the courier's last scan. Its other work ends 3 or 30 days after what it is about, and this has no end: the shopper's page goes on saying that the money comes.
- **Once every parcel of the order is back,** it is told while ₹1 or more of the payment is left, the delivery included. The amount is the one that the shopper reads.
- **While another parcel of the order isn't back,** it is told while Medusa says that ₹1 or more is owed. Medusa counts the pieces that came back once they are received, so this begins with Receive the parcel, and ends when their own price has gone. What Admin offers a second time isn't owed, as at a press of Refund (ADR 0191).
- A cash order is never told. A cancelled one isn't either: the job gives its money back, and tells when that fails (ADR 0191).
- **Each report is an issue of its own in Sentry, by the order and the day in India,** so each one sends an email. Sentry sends one as an issue opens, and none for the next report of an issue that is still open.
- **The job looks at each order with a parcel back once a day, whatever it finds,** since such orders are only ever more. When it last looked is in Redis. So pieces that are received just after a look are told a day later at the latest, and a Redis that was emptied costs a second report of the day, in the same issue.

## Considered options

- A stage worked out from the courier's last label alone. Rejected: "IN TRANSIT" after "RTO INITIATED" would put the parcel on its way to the shopper again.
- Every label that begins with "RTO". Rejected: the next one that Shiprocket adds may say something else, as "RTO REQUESTED" does.
- Shiprocket's numbers in place of its labels, as its documents advise. Rejected, as in ADR 0143: the same number means one thing in `current_status_id` and another in `shipment_status_id`, and the tracking read's rows needn't have one.
- Filling in `returning_at` for old shipments in the migration. Rejected: the label says it at each read, and the list then stands in one place.
- An email to the shopper when the parcel turns round. Not asked for. The page says it.
- The operator told by the parcels of the last 3 days, as of everything else the job looks at. Rejected: the shopper would wait for good once nobody acted on the first emails.

## Consequences

- An order's stage has two more values in the shared contract. The storefront and the backend of one release go out together, since an older storefront can't read them.
- A label that Shiprocket adds later starts no way back until it joins the list. Order operations shows it as the courier wrote it.
- Money of an order paid online that the operator had marked as paid (ADR 0191) isn't in the sentence about the refund, nor in the operator's report once every parcel is back: it goes back by UPI, by hand.
- A refund made in Razorpay's dashboard is told as still to go until a press of Refund in Admin finds it (ADR 0191).
- This replaces, in ADR 0143, that every label but the four families is only stored, and that the shopper reads the courier's status whatever it is; and, in ADR 0101, that the stage comes from the newest fulfilment.
- The cases are in `parcel-back.spec.ts` ("as its shopper reads it", and for the operator "whose money hasn't gone back"), `follow-ups.spec.ts` and the browser's `order.spec.ts`; the edges of the list and of the time in `tracking.unit.spec.ts`, of the words in the storefront's `order.test.ts`, of what is owed in `returned-not-refunded.unit.spec.ts`, and of the issues in `report.unit.spec.ts`. One old case of `courier.spec.ts` had pinned the returned parcel as on its way with the courier's label, and now has it as back.
