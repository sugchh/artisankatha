---
status: accepted
---

# The operator pauses ordering in Admin, and every page says until when

Slice 47 in round 3. The operator needs to stop new orders for a while, such as for a holiday, with the store still open to browse. The store's switches have held `ordering_paused` since ADR 0119, and nothing read it. The owner chose on 15 December 2026 to pause in a form in Admin.

## How it works

- The Ordering panel is at the top of Admin's Store page (Settings, Store). Its form asks for one thing, the day ordering reopens, which is optional, and shows the sentence shoppers will read. "Open ordering" is one press.
- The old store's operator types `ordering_paused` and a date into the metadata editor. A key or a date mistyped there did nothing, or lifted the pause.
- The form saves through `POST /admin/ordering`, whose workflow writes the switch into the store's metadata and keeps everything else in it as it stands, a mistyped holiday included. Medusa writes the whole metadata at once, so two edits in the same moment could lose one. One person edits the store. Admin's metadata editor still shows the two rows `ordering_paused` and `paused_until`: a save from an editor opened before a pause opens ordering again, and an emptied row makes the switches unreadable, which reads as open. Change the pause in the panel only. The Issue holds the fix, a rule that keeps both rows on any other save of the store.
- The day opens nothing by itself. It is what a shopper reads, and the operator opens ordering. A day gone by reads "for now", so nobody reads a day that has passed, and the form refuses one.

## What a pause stops

- The backend refuses the start of every payment with `ordering_paused` (409): a cash order, and a payment session of either provider, before Razorpay is asked for an order. The order hook refuses a cash session that was made before.
- An online payment that began before the pause still makes its order. The money may have left the shopper's account already. A press of Pay or Place order opens it meanwhile (ADR 0196).
- The bag still works, and so does Add to bag.
- Pay on a payment session that stands asks the backend for the pause at the press, past the storefront's cache, and refuses when it can't get an answer.
- A bag whose total is ₹0 is ordered with no payment, so nothing refuses it. It needs a promotion that takes the pieces and the delivery to zero, and the store has none. The Issue holds the fix.

## What a shopper sees

- One sentence, the pause notice: "Checkout is paused until Monday 12 October." or "Checkout is paused for now." It stands in the announcement bar's place on every page but the checkout, under Add to bag, and over each turned-off Checkout and Pay as the reason they name.
- The storefront reads the switch from `GET /store/storefront`, kept under the `settings` tag. The store's own event drops the tag, so a pause shows at the next request (ADR 0051).
- The reader waits for a request before it looks at the clock. Next.js refuses a page that reads today's date before anything on it has waited for one, and on a page whose other reads were slower the pause was the first.
- A read that fails shows no pause. The backend's refusal stays the guard.

## Old cases

- The switches are at version 3 alone. The cases that read versions 1 and 2, or move them on, stay out: this store never wrote either, and the old store's own has been at 3 since its ADR-269.
- setup-store stops on a date or a holiday that is no date, and names it. The case's version 2 switches are version 3 here.
- The case of a whole production setup waits for the shipments (slice 65), since it reads their provider. The store's own case holds that a production store starts paused.
- `pause.spec.ts` pauses and opens through the panel. The old one saves the metadata as the editor does.

## Considered options

- Opening ordering by itself on the day. The operator would have to be ready at midnight, and a forgotten pause would lift itself.
- Hiding Add to bag, or a page that says the store is closed. A shopper who can fill a bag now is a shopper who can come back to it.

## Consequences

- Every page has one more read at request time, from the cache.
- While ordering is paused the bar is 8 px taller than the announcement it replaces, so a page can move down once as it loads.
- The payment hold (slice 58) starts payments through a route of its own, and asks the same rule.
