---
status: accepted
---

# The bag's summary reads delivery from Medusa, and the phone's bag pins its total

The old bag page sums the order in a khadi panel, "Order summary": the subtotal, the delivery and the total, with "Add ₹250 more for free delivery." under them while the bag is short of the free sum, and Checkout. Below 768 px the same total sits over Checkout in a buy bar pinned to the foot, 108 px in all, and the summary's own Checkout gives way to it. The old store worked the fee and the free sum out from a business record in its code. Here Medusa's shipping option holds both prices (ADR 0007), and the operator changes them in Admin. The owner chose on 7 December 2026 to read the free sum from Medusa too, and to pin the total bar as the old store does.

- `lib/delivery.ts` reads the free sum from the option's prices, which the Store API answers with their rules for a cart that has no address yet: a rupee price of nought whose one rule is `item_total` at a sum or more, as `set-up-delivery` writes it. Any other rule promises nothing the bag can say, so the sentence is left out. So does a rule whose value is no amount, such as Admin's "1e+21", or a price list the store can't read: a broken free price costs the sentence, never the fee, so the bag and the checkout still open.
- The delivery's read moves from `lib/data/checkout.ts` to `lib/data/delivery.ts`, since the bag reads it too. The Store API answers each option whole, whatever `fields` asks, so the read sends no `fields`.
- `orderSums` writes the summary's rows from the bag's subtotal and the delivery, and says what is left to the free sum while Medusa still charges the bag, and nothing once delivery is free, as the old summary does. The fee comes from Medusa's own price for the cart, and the sentence only from the free price's rule, so the two never disagree about which price applies.
- The page asks Medusa what delivery costs only for a bag with pieces, after the bag's read. While Medusa offers no way to deliver, the summary shows the subtotal alone, in a summary line's Body 700, with no total, no delivery row and no sentence, and the bar shows the subtotal. `DESIGN.md` keeps the Price role for an order's total.
- `components/commerce/order-summary.tsx` draws the panel by `DESIGN.md`'s Order summary: khadi at 16 px corners, a transparent 1.5 px edge, 24 px padding, jute rules between rows, every amount at the right in Bricolage 700 with tabular figures, and the total in the Price role. The checkout's summary joins it when slice 57 comes back.
- The page sets the lines and the summary in the old store's columns: from 1,024 px the lines take seven of twelve and the summary the last four, and the summary goes under the lines when its column would be narrower than 16rem, as with the text enlarged. Below 1,024 px the summary keeps the lines' measure. The classes stay in the page until the checkout needs them. Keep browsing sits at the heading's right from 768 px, and under the summary on a phone.
- `BuyBar` takes a `kind`, `piece` or `total`, written as `data-buy-bar`. theme.css gives the `total` bar's height to the root's scroll padding, `calc(6.75em + env(safe-area-inset-bottom))`, 108 px at the default size. The bar's total row wraps, its amount staying at the right, as `DESIGN.md` asks of an amount with the text enlarged.
- The drawer's Checkout, the summary's and the bar's are one component, `CheckoutLink`, "Checkout" with its arrow. The page's link said "Check out", and the round 1 journey in `pages.spec.ts` presses it by that name, so the journey now presses "Checkout".
- From the old `bag-page.test.tsx`: its head case runs without the h1's `tabindex`, which comes with the toast that gives the h1 the focus, and with the count still a status region, so a screen reader hears the new count after a change until slice 49's status region takes it over; its phone bar case runs on this store's bar classes (ADR 0080) and without the summary's group, which comes with the muted amounts; its summary case waits for the hold's note (slice 58), and a case of the store's own sums the summary. Its case of `connection()` before the bag's read is left out: the cookie's read waits for the request already, so a prefetch draws no bag. Its other cases come with slice 49's later lessons.
- The old `bag.spec.ts`'s bar case presses a line's Remove and reads the toast, so it waits for slice 49. A case of the store's own reads the bar on a phone: the total over Checkout, 108 px at the foot with its room kept, the summary's Checkout hidden, and Checkout reaching the checkout.

## Considered options

- The free sum read from Medusa's option, chosen. One place holds the number, and a change in Admin changes the sentence.
- The free sum as a constant in `packages/shared`, as the old store's business record had it, with a test that it matches Medusa's option. Rejected: two places hold one number, and the test would need Medusa running.
- No bar on the bag's phone page, Checkout in the summary only. Rejected: a long bag pushes Checkout off the first screen, and `DESIGN.md` pins the bar on the bag.

## Consequences

- The bag page makes two reads of Medusa one after the other, the cart and then its shipping options, about 3 KB, where it made one.
- A free price with a rule the store doesn't read, such as one by weight, shows no sentence until the store learns it.
- The Store API's options carry the stock location's address, as ADR 0007 says.
