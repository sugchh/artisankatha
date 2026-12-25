---
status: accepted
---

# GST is charged by the store's own tax provider at each piece's rate class, inside tax-inclusive prices

Slice 35 in round 3. Until now the store charged no tax: no tax region, no provider, and rupee prices that Medusa read as tax-exclusive. The old store charges GST by each piece's rate class through a tax provider of its own, with every price entered and shown inclusive of GST. This store brings it, from the old store's code and tests (its ADRs 84, 91 and 117), on Medusa 2.23.1.

## The rules

- `packages/shared/src/gst.ts` holds them once: four rate classes (`flat_3` for imitation jewellery, `flat_5`, `apparel_threshold`, `flat_18`), a rate table dated by the IST day a row starts (the 56th GST Council's rates, from 22 September 2025), the rate for one piece at its price after discount, the supply type, and the tax lines. Inside the warehouse's state a rate is CGST and SGST at half each; across a state line it is one IGST line. Delivery takes the highest rate among the pieces it carries. A Council change is a new row with a later day, not new code. Nothing reads the clock: the caller passes the moment.
- The apparel class is 5% while one piece's taxable value after discount is at most ₹2,500, so up to ₹2,625 with the tax, and 18% above it.
- The old store's paise arithmetic for an invoice line, reading Medusa's tax lines back, and the e-way bill wait for the invoices (slice 64). Their twelve old cases in `gst.test.ts` wait under `it.skip("slice 64: …")`, by the rule for later slices.

## The provider and its hook

- `src/modules/gst` is a provider of Medusa's tax module, `tp_gst_gst`, registered in `medusa-config.ts`. It is pure over what Medusa hands it: a cart's lines, its delivery lines and the delivery state. Medusa's own tax rates for the region play no part.
- A tax provider can't query other modules. Medusa's `setTaxLineContext` hook, on both cart tax workflows (`updateTaxLinesWorkflow` and `upsertTaxLinesWorkflow`), is where a provider's data comes from: `src/workflows/hooks/gst-tax-context.ts` reads the cart with each piece's class through the facts link, and the warehouse's state, and passes them as `additional_context.gst`. It carries every line of the cart, since Medusa asks about the delivery in a call of its own.
- A cart with no delivery state gets no tax lines. A state outside India is the shopper's error (`INVALID_DATA`). The provider refuses, rather than guess a rate, a calculation without its context, a line the context doesn't know, a piece with no class, a warehouse with no state, and a discount that doesn't include taxes.

## Prices include GST

- setup-store makes both price preferences Medusa reads tax-inclusive: the rupee's, which every price entered by currency takes, and the region India's. It makes the tax region India on `tp_gst_gst`, and moves one still on Medusa's system provider across. Each is an item `--check` reports. A new store's currency and region are made tax-inclusive from the start.
- So a shopper pays what the price says: GST is the part of it that Medusa names. A cart of ₹999 at 5%, ₹399 at 18% and ₹99 of delivery still costs ₹1,497, of which ₹123.54 is GST. The bag, the checkout and the order page read Medusa's tax-inclusive totals and don't move.

## A piece's class

- `gst_rate_class` joins the facts table (one migration from `medusa db:generate catalog`), the shared schema, Admin's facts form (a "GST" section whose options keep the old names, Flat 3 to Flat 18, with a hint) and its summary, and the product route's facts.
- The publish gate hides a piece whose class isn't set (`gst_rate_class_missing`): such a piece can't be taxed, so it can't be sold.
- The seed saves each record's class with a new piece. A piece it keeps whose facts have no class gets its record's, beside the facts it has, through the facts workflow. On a copy of the owner's development database the seed filled the class of all 73 seeded pieces, and all 73 then passed the gate; a second run filled nothing.

## Promotions

- A discount on the pieces must include taxes, as the prices do: the context reads each piece's price after its discount, and a discount that excludes taxes would need the very rate that price decides. Admin refuses such a promotion where the operator saves it (`tax-inclusive-promotions.ts`, on Medusa's `promotionsCreated` and `promotionsUpdated` hooks), and Medusa's compensation keeps nothing of it. Free delivery passes: its discount lands on the delivery. Until 23 December 2026 it stopped every order that paid for delivery, since the checkout added up the fee without it (ADR 0194).
- A fixed amount off the delivery is refused in the same place since that day. Medusa takes it off before GST, whatever the promotion says of taxes, so the shopper gets more off than it says. A percentage off the delivery works (ADR 0194).
- The old store refused every Buy X Get Y promotion, since Medusa 2.21.1 left its discounts unmarked. Medusa 2.23.1 marks them as including taxes when the promotion does (`@medusajs/promotion`, `compute-actions/buy-get.js`). On 14 December 2026 the owner chose one rule for every type (old issue sugchh/artisankatha-labs#626): a Buy X Get Y promotion is judged by its own flag. The old unit case that named every Buy X Get Y promotion now judges it by that flag, and `gst.spec.ts` carries one that includes taxes through a cart. Admin's form still saves every Buy X Get Y as not including taxes, so the operator can't make one there today.

## What a shopper sees

- A piece's page says "incl. GST" 8 px after its price, on its baseline, in Small dust (DESIGN.md, Price). The old browser helper that finds the price by that note comes back in `product.spec.ts` (ADR 0067 had set it aside).
- An order's page ends its sums with "Prices include taxes." in Small dust (DESIGN.md, An order's page).
- The checkout's total doesn't change, and nothing at the checkout names GST, as in the old store.

## Tests

- Brought: the old `gst.test.ts` (twelve cases wait for slice 64), `gst/context.unit.spec.ts`, `gst/service.unit.spec.ts` and `http/gst.spec.ts`, and setup-store's waiting slice 35 case. The seed's two waiting cases of the sarees' and the jewellery's classes run.
- The store's own: the state by its name, the gate's class, a cart's total kept with its GST named, a Buy X Get Y promotion that includes taxes, and the seed's class for a kept piece.
- Every test piece now has a class, since a cart with an address can't be taxed without one.

## Consequences

- From the commit that adds the gate's class until the seed runs, a development store whose pieces were saved before this lesson shows none of them: each lacks a class. The lesson's stage runs the migration, setup-store and the seed in that order.
- Medusa's order tax workflow (returns, exchanges, claims, order edits, draft orders) has no hook yet, so the provider refuses there with a 500. The refunds and returns lessons add it with the same reader. Another number of a piece that the order has already asks for no tax, and keeps to the discount that the shopper paid it at (ADR 0194).
- Medusa computes a cart's tax before it refreshes the cart's promotions, and applying a code doesn't recompute it. A promotion that moves an apparel piece across ₹2,625 can leave the rate of the cart's last change on the order until the cart changes again. What the shopper pays doesn't move; the GST recorded can. The start of a payment has worked the tax out again since 23 December 2026, before it takes the amount (ADR 0190). Medusa left it wrong in two more ways, which that cures too: the same piece added again can get SGST twice, and one whose price the operator moved across ₹2,625 kept the old rate when only its number changed.
- A promotion saved before this change keeps Medusa's default, not including taxes, and would fail every cart it matches. The development store has none. setup-store should report one: an Issue, with a warehouse state cleared in Admin, which would stop every checkout.
- A cart holding a piece that loses its class answers 500 with Medusa's words, at its own owner only: an Issue, with lesson 106's open row for a hidden piece in a cart.
- Lines already in an open cart keep the tax-inclusive flag they had until the cart changes. Run setup-store before the store has carts, or empty the bag.
- Rejected: taxing a piece with no class at 18% or at zero; Medusa's own tax rates per state; a provider that queries through a container it doesn't have; refusing every Buy X Get Y promotion still (the owner's choice).
