---
status: accepted
---

# Edit order takes another piece, and says in words what it doesn't take

A shopper who has ordered asks for one more piece. Admin's Edit order offers it, and until 25 December 2026 it answered an error: Medusa works out a new piece's tax in its order tax workflow, which the store's GST provider had no facts for (ADR 0117). The operator could change how many there are of a piece, and nothing else.

## Which piece goes in

- **One whose GST rate, at its price, is no higher than the delivery's.** The delivery was taxed at the highest rate among the pieces that it carries (ADR 0117), and an edit leaves the order's tax lines as they are. With a dearer rate beside it, the invoice would state a delivery at too low a rate. A piece at a lower rate changes nothing of that. The owner chose to refuse a higher one: "This piece is taxed at 18%, and the order's delivery at 5%. Have the shopper order it on its own."
- **Its rate is that of the day the order was placed**, as each other rate of the order is (ADR 0194). A change of the law since then moves no edit. The pieces already in the order keep the tax lines that they were charged with.
- **Its tax lines go with the price that it has in the end.** Medusa writes them once, as the piece goes in. A price that is changed later in the same edit can bring apparel from 18% to 5%, so the store writes them again.
- **It costs the shop's price of that day**, or the one that the edit gives it, with GST in it as in every price of the store, and with no discount: no change of an order works its promotions out again (ADR 0194). A price under nought is refused.

## What is refused, and where

Each is refused as the piece is added, as its number or price changes, and once more as the edit is confirmed. So an edit that a stopped backend left halfway goes no further, and stays open. Nothing of a refused piece is kept.

- A piece at a higher rate, as above.
- **A piece without a GST rate class.** The words say where to pick one. Medusa asks for its tax before the store's own look, so the tax hook says the same words, whichever of Medusa's changes of an order asked.
- **Any piece, once the address has moved to where GST is split another way.** The order was charged CGST and SGST, the new piece would get IGST, and no invoice states both. Create shipment refuses that order already (ADR 0192).
- **A piece that isn't sold with cash on delivery, in a cash order.** The courier would collect cash for it all the same. The words say to order it on its own and pay online. This one is said before the rate, since its advice covers both.
- An order that was charged no GST, or has no address in India. No invoice could be written for it.

## A cash order stays within what cash goes up to

The courier collects what the order comes to (ADR 0192), and the checkout takes no cash order over ₹5,000 (ADR 0100). An edit keeps to the same limit, by the owner's decision of 25 December 2026: "This order would come to ₹6,600. Cash on delivery goes up to ₹5,000. Have the shopper order the rest online."

- **It holds for everything that Edit order does**: a new piece with its number and its price, and the number and the price of a piece that was bought. Each is refused as it is made, and once more as the edit is confirmed, as above.
- **Exactly ₹5,000 goes**, as at the checkout, and a paisa over doesn't.
- **An edit that leaves the order at no more than it comes to now always goes.** So an order that is past the limit already can be made smaller, though it stays past it.
- **GST speaks first.** A piece or a price that the order can't take whatever it comes to is refused for that.
- An order paid online isn't asked, whatever it comes to: the courier collects nothing for it.

## Edit order alone takes a piece, and nothing takes a delivery

Medusa has other ways to put something in an order that stands, and each shares its order tax workflow. The store has shut their routes (`lib/shut-routes.ts`), so each is refused before anything is saved, whoever calls it.

- **A claim and an exchange take no new piece**, since the store ships neither: "The store can't send a new piece on a claim or an exchange. Take the return, and have the shopper order again." The pieces that come back on one are taken as before.
- **An edit, a return, a claim and an exchange take no other delivery**, there or back. The store charges delivery once, at the checkout, and nothing for the pickup of a piece that comes back. Medusa taxes such a delivery by itself, without the pieces whose rate it follows, so the store's GST provider has no rate for it. A return goes through without one.
- **A draft order from before ADR 0195 takes nothing**: no piece, no delivery and no other address. It can be deleted, as before.

## How it is built

- `lib/added-piece.ts` has the rule and its words. `settleAddedPieces` reads the open edit as Medusa's preview shows it, refuses, and puts the tax lines right. It is one step, `settle-added-pieces`, of three workflows: `add-pieces`, `change-added-piece` and `confirm-order-edit`. When one of them fails after it, the step gives the old tax lines back.
- The first two stand behind files of the store's own for `POST /admin/order-edits/:id/items` and `POST /admin/order-edits/:id/items/:action_id`, in place of Medusa's, as ADR 0194 did for the number of a bought piece. Medusa's own workflow does the work under the store's hold of the order's lock. Its `DELETE`, which takes the piece out of the edit again, stays Medusa's.
- `lib/edited-cash.ts` has the cash limit and its words. It compares what Medusa's preview of the open edit comes to with what the order comes to now, and only reads. It is the step `refuse-over-cash-limit`, right after the looks at the GST in those three workflows and in `change-edited-quantity`, the store's own for the number of a bought piece (ADR 0194). What a refused press wrote is undone, the tax lines too.
- `gst-tax-context.ts` hooks Medusa's order tax workflow beside its two for a cart. The provider then taxes at the rate of today and the price of the shop, and the step after it goes by the order's day and the edit's price.

## Considered options

- Tax the delivery again at the higher rate, so that any piece goes in. Rejected: the delivery's GST is part of what was charged as the order was placed, and an edit changes none of that.
- Judge the piece in the tax hook alone, and leave Medusa's routes as they are. Rejected: Medusa asks the hook once, before the edit's own price is written, and never again.
- Leave the choice of a piece not sold with cash to the operator. Rejected: the shop refuses the same bag at the checkout.
- Refuse every edit that leaves a cash order past the limit. Rejected: an order that is past it already could then be made smaller only in one go, down to ₹5,000.
- Tax another delivery at the order's highest rate, and let it in. Rejected: nothing would ship by it, and the shopper would owe it, or get so much less back.
- Hide Admin's own forms for a claim and an exchange. Rejected: a claim whose piece only comes back goes through one of them.

## Consequences

- An order paid online waits for the rest of its money, as when a number goes up: the page says "Not paid yet", and Create shipment refuses it until the rest is marked as paid (ADR 0192).
- Admin's claim and exchange forms keep their Outbound part, and show the words as the operator saves a piece there. The claim or the exchange stays open until it is cancelled.
- Admin offers Return shipping in a form only once somebody has made a return option under Locations & Shipping, which the store's setup doesn't. A claim and an exchange then show the words. **Create return shows none**, which is Medusa's own: the option stays in its field, at ₹0.00, and the return goes through without it.
- A piece without its HSN code or item type goes in, and Create shipment names it, as for any other piece.
- Admin's undo of a change in an open edit is Medusa's own `DELETE`, which looks at nothing. Undoing a lower number can leave a cash edit past the limit until Confirm, which refuses it.
- Look at the two routes when Medusa is upgraded, with those of ADRs 0191 and 0194.
