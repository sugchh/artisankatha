---
status: accepted
---

# A receive with no piece in it holds nothing of an order back

A shopper sends two pieces back in two parcels. The operator receives the first in Admin's Receive items, and presses Refund for it. But just after Save, Medusa's page finds no receive open, begins the next one by itself, and fills in every piece that the return asked back. With one of them in, that is more than is left, so Medusa refuses the pieces and keeps the receive. It is an open change of the order, beside which Medusa writes nothing else, and Admin shows it nowhere. Refund, Cancel order, Create shipment, the courier's scans and the follow-up job all stopped at it. The owner asked for this to be fixed on 25 December 2026.

ADR 0192 refused a receive of a return that is all in. This is the same fault while pieces are still missing, and that receive can't be refused: the missing piece may be here.

## The rule

- **A receive that is open with no piece in it is closed by whatever has to write on the order** (`closeEmptyReceive`, `lib/open-changes.ts`): Refund, Cancel order and the follow-up job before they put the order's books right, which reads what is open already, Create shipment before it goes on with a parcel, a courier's scan, and Admin's Mark as shipped, Mark as delivered and cancel of a fulfilment. It is closed as Medusa's own cancel of a receive closes it.
- No piece in it means that none is typed in, neither a whole one nor a damaged one.
- **A receive with a piece in it still holds everything back**, in the words there were. It is the operator's count, and only they know whether it is done.
- The return stays as it is. What came in so far keeps its place in stock and its credit note, and the missing piece is received later, in a receive of its own.
- A scan that waits on its shipment for a change of the order (ADR 0192) no longer waits for a receive that has become empty.
- Receives alone. An edit, a claim, an exchange, a transfer or a return that is being asked for stays open until the operator confirms or cancels it, with pieces in it or without: the operator began each of them, and it says what they are about to do.

## A piece typed at the same moment

- `receive-items` and `dismiss-items`, by which Admin types whole pieces and damaged ones, wait for the lock of the order's refunds, as the routes that open and confirm one do (ADR 0191). Everything that closes a receive holds that lock too, so what it found empty is still empty as it closes it. A piece that was first is found, and the press is refused. One that is second finds the receive closed.
- That one is refused in words of the store's: the receive isn't open any more, nothing was typed, and to reload the page. Medusa's own name an "Order Change", which Admin's page shows nowhere. A page that is loaded again begins a new receive.
- The routes that change or empty a number that is typed already don't wait. There is a piece in that receive, so nothing closes it.

## Tests

- `open-receive.spec.ts`, on the booted backend: the refund of the piece that came, and the other one received later; a piece typed in, whole and damaged; a piece typed in the middle of a refund, and a refund in the middle of a piece typed; a cancellation, a parcel booked, a parcel marked as shipped, a scan, a scan that had waited, and the job. Each failed first.
- `received-returns.unit.spec.ts` has what counts as a piece, and `wait-for-refunds.unit.spec.ts` the lock of the two routes.
- No old case changes.
- Tried on 25 December 2026 in Admin itself, with an order of two pieces paid in Razorpay's Test Mode: Save began the next receive with nothing in it, Refund sent the received piece's price once, and the page, opened again by its address, began a receive that took the other piece.

## Considered options

- Refuse to begin a receive while a return is partly in. Rejected: the missing piece could never be received.
- Begin it only once a piece is typed, by a page of the store's own in place of Medusa's Receive items. Rejected: the form is Medusa's, with its damaged pieces and its stock, and would have to follow each upgrade.
- Have the follow-up job close such a receive after a while. Rejected: the operator presses Refund a moment after Save, and the job is minutes away.
- Close one that has a piece in it too. Rejected: the operator may be counting the parcel in another tab, and would lose the count unseen.
- Close it inside the lock of the order's refunds itself, for everybody who takes it. Rejected: Medusa's own routes that open and confirm a receive run under that lock, and would find theirs gone.

## Consequences

- An operator who has Receive items open and nothing typed yet can find it closed by somebody else's press, a scan or the job. They read so at the first piece they type, and nothing is lost.
- After such a Save, Admin still says "Cannot receive more items than what was requested to be returned" beside "Return received successfully". That is about the receive that the page began, and the pieces are in.
- **Admin has no button for the rest of a return.** Its Receive items shows only while nothing of the return is in (2.23.1). The page itself takes the missing piece when it is opened by its address, which the guide says. A button in Order operations would be a change of its own.
- Medusa's own route that empties the number of damaged pieces fails (2.23.1), so such a receive is emptied by leaving the page, which cancels it.
- This adds to ADR 0191, whose lock two more routes wait for, and to ADR 0192, "What comes back".
- No package is added, and no migration.
