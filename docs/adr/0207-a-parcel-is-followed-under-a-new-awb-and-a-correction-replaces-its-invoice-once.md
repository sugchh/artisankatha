---
status: accepted
---

# A parcel is followed under a new AWB, and a correction replaces its invoice once

## A new AWB is taken over

A parcel can go to another courier after it was booked: the operator changes the courier in Shiprocket's panel, or Shiprocket does. It then has a new AWB on the same order of Shiprocket's, and the scans name the new one alone. The store knew a parcel by the AWB that it was booked with. So its order stood still from then on, its cash wasn't recorded, and the shopper's link went to an AWB that was cancelled.

- **A scan whose AWB no shipment has is matched by Shiprocket's own id of the order**, which the webhook sends beside the AWB as `sr_order_id`. Only a shipment under way is matched: one that is back in the warehouse or cancelled is over.
- **Shiprocket's word decides.** The webhook carries no signature (ADR 0143), so the store reads the order in Shiprocket's list and takes the AWB only when the parcel has it there. Then it takes the scan as any other: Delivered still waits for the tracking read, which is asked by the new AWB.
- **The new AWB goes everywhere that the old one was:** the shipment, the parcel's own record in Medusa and its label, and with them the shopper's page, the "on its way" email and Order operations. A parcel that had left already sends no second email. A number that the operator typed in Mark as shipped stays beside it.
- **The link to the old label goes.** That label names the old AWB, and would send the parcel to the courier that no longer has it. The new one is in Shiprocket's panel. A press of Create shipment that goes on with a parcel that Medusa doesn't have yet makes a new label.
- **The shipment keeps the AWBs of before** (`earlier_awbs`), and a scan of one of them changes nothing, whenever it comes. It names the same order as the new one's.
- A scan of the old AWB that came before the new one was known, and still waits for a change of the order to be over (ADR 0192), is the parcel's and is taken: it can be the pickup that sends the shopper's email.

## A scan that no shipment takes

- **The operator is told, once for each AWB, when the parcel is the store's** (`scan_unmatched`): the scan names the order of a shipment under way whose parcel has another AWB, or an order at Shiprocket that the store booked and has no shipment under way for. Which orders the store booked, their comment says, where every booking puts Medusa's id of the order (ADR 0192). Each AWB is an issue of its own in Sentry, so that the email comes while another's is still open.
- **Any other parcel is only logged.** The account has the old store's parcels too, whose scans come to the same address.
- **When Shiprocket can't be asked,** a scan that named a shipment's order waits on that shipment, and the follow-up job asks again, as for any scan that couldn't be taken. One that names no shipment is only logged, since nobody knows whose it is, and the parcel's next scan asks again.

## How it runs

- The scan is kept on its shipment first, with the AWB that it named, and the AWB is taken over under the order's own parcel's lock. So two scans of the new AWB at once take it over once.
- The parcel in Medusa is written before the shipment. A backend that dies between the two leaves the shipment with the old AWB and the scan waiting, and the next run writes both.
- The lock of the scans that a shipment keeps is named by the shipment, no longer by the AWB, which can change under it.

## What comes from Shiprocket's documents alone

The store's account had no order to track on 25 December 2026, so no real parcel has shown any of this. The documents were read that day.

- [Generate AWB for Shipment](https://apidocs.shiprocket.in/api/v1/ops/assignAwb.md): a change of courier, `status: "reassign"`, is asked for the same shipment, which gets the new AWB. It is refused once the parcel was picked up or is out for pickup. **That the order's id stays the same is read from this, and from nothing that says it.** The first parcel that changes its courier confirms it. If it doesn't stay, the scan names an order that the store has no shipment for, and the operator reads `scan_unmatched` as long as the comment is there.
- [Webhooks](https://apidocs.shiprocket.in/guides/webhooks.md): `sr_order_id` is a number, `order_id` the store's reference, and both are in every update. `return_awb_code` has the AWB of the way back when a courier gives it one. The store doesn't read it.
- [Get Tracking through AWB](https://apidocs.shiprocket.in/api/v1/ops/trackAwb.md): an AWB that "is no longer the shipment's current AWB" answers "Ohh! AWB has been cancelled.", with no status.
- Seen on the real account: the list of orders answers an empty list for a reference that it doesn't have, which the store reads as an order that isn't its own.

Considered:

- Taking the AWB from the webhook alone. Rejected: the webhook isn't signed, and the store takes neither a delivery nor a return on its word alone (ADR 0143).
- Matching by the store's reference, `order_id`. Rejected: the old store's orders are numbered alike (ADR 0192), and Shiprocket's id is one order's for ever.
- Asking Shiprocket for every open parcel's AWB in the follow-up job. Rejected: the first scan says it, and until then nothing has happened that the shopper or the operator waits for.
- Making a new label by itself. Not asked for: whoever changes the courier prints the label there.

The cases are in `new-awb.spec.ts`. One old case of `courier.spec.ts` had pinned that a strange AWB is never reported, and now has it told once.

## A correction replaces the invoice once

The operator can correct a delivery address in Admin before the parcel leaves, often after the courier refused the first booking. The next press of Create shipment then cancels the invoice and the courier order made from it, and makes both anew (ADR 0192). When only the phone number was corrected, every later press did the same again, and no parcel left. The new invoice was written by a comparison that didn't look at the phone, so it named the buyer alone, with the old number, and the next press compared that number with the order's.

- **One comparison decides both what an invoice names and whether it still stands** (`sameParty`, `modules/invoicing/snapshot.ts`). It compares two parties as the invoice prints them: the name, the address, the state and the phone. So an invoice always stands for the address that it was written for, and each correction replaces it once.
- **An invoice names the delivery's party beside the buyer when any of these differs, the phone alone too.** The buyer stays the billing address with the number of then, since a correction in Admin changes the delivery address only. The PDF prints the second party under "Delivery address", as it does for another street.
- **An e-way bill belongs to its invoice** (ADR 0192). For a parcel of ₹50,000 or more the first press after a correction replaces the invoice and stops for the number of a new bill, and the next one books the courier with it.
- An invoice from before this record, written after such a correction, is replaced once more at the next press. One that can't be replaced, of an earlier month or answered by a credit note, stands with the number of then, as ADR 0192 says of an address in the same state. The courier has the right number either way: it is told the order's own.

`parcel-booking.spec.ts` corrects the phone number, the name and the street of a parcel that had stopped at its AWB, and presses three times more: one invoice cancelled, one courier order cancelled, and one parcel booked.

Considered: leave the phone out of both comparisons, so that the first invoice stands. Rejected: a tax document that travels with the parcel would give a number that the operator knows to be wrong.
