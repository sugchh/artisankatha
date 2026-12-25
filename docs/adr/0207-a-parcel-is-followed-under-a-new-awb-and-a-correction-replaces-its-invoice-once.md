---
status: accepted
---

# A parcel is followed under a new AWB, and a correction replaces its invoice once

## A correction replaces the invoice once

The operator can correct a delivery address in Admin before the parcel leaves, often after the courier refused the first booking. The next press of Create shipment then cancels the invoice and the courier order made from it, and makes both anew (ADR 0192). When only the phone number was corrected, every later press did the same again, and no parcel left. The new invoice was written by a comparison that didn't look at the phone, so it named the buyer alone, with the old number, and the next press compared that number with the order's.

- **One comparison decides both what an invoice names and whether it still stands** (`sameParty`, `modules/invoicing/snapshot.ts`). It compares two parties as the invoice prints them: the name, the address, the state and the phone. So an invoice always stands for the address that it was written for, and each correction replaces it once.
- **An invoice names the delivery's party beside the buyer when any of these differs, the phone alone too.** The buyer stays the billing address with the number of then, since a correction in Admin changes the delivery address only. The PDF prints the second party under "Delivery address", as it does for another street.
- **An e-way bill belongs to its invoice** (ADR 0192). For a parcel of ₹50,000 or more the first press after a correction replaces the invoice and stops for the number of a new bill, and the next one books the courier with it.
- An invoice from before this record, written after such a correction, is replaced once more at the next press. One that can't be replaced, of an earlier month or answered by a credit note, stands with the number of then, as ADR 0192 says of an address in the same state. The courier has the right number either way: it is told the order's own.

`parcel-booking.spec.ts` corrects the phone number, the name and the street of a parcel that had stopped at its AWB, and presses three times more: one invoice cancelled, one courier order cancelled, and one parcel booked.

Considered: leave the phone out of both comparisons, so that the first invoice stands. Rejected: a tax document that travels with the parcel would give a number that the operator knows to be wrong.
