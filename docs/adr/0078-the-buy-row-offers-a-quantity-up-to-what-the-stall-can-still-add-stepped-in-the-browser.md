---
status: accepted
---

# The buy row offers a quantity up to what the stall can still add, stepped in the browser

The old store's buy row takes a quantity before Add to bag when two or more of a piece can go in: minus and plus in a pill, the quantity between them, stopped at one and at what the stall can sell less what the bag holds. Its words beside the pill say nothing while the bag holds none, since the stock line gives the count (ADR-244). Once the bag holds some, they say why the stop is lower: "2 more available. Your bag holds 1." At the stop they say "No more available". Until lesson 75 this store added one piece a press, and Issue 35 asked for the stop at the stock with the old words.

- `quantityChoice(bag, variantId, available)` in `lib/bag.ts` writes the choice from Medusa's count (ADR 0076) and the bag: the most one add takes, the words beside the pill, and the words at its stop, in the old store's words. It offers none for a piece the stall doesn't count, has none of, or can add only one of.
- The stop is never more than the ten a line holds (`MAX_QUANTITY`, since lesson 12), which the old store doesn't have. Where the stall has more than ten, the stop is ten, and the words at it say "A bag takes 10 of a piece at most". Add to bag's refusal at that stop says the same, in place of "Your bag holds 10 of this piece, the most it takes.", which a quantity of three on a bag of eight would make untrue.
- `addToBag` posts the quantity the form carries, one when it carries none or no whole number from one to ten, and writes nothing when the quantity would take the line past ten. The stall still checks the stock at each add (ADR 0075).
- Minus and plus are plain buttons that step the quantity in the browser. In the old store they are submit buttons of the form, so that a press before the page's scripts run posts it and the answer draws the next quantity. Measured on 7 December 2026 on Next.js 16.4.6: the page a plain post loads holds the action's answer only in its inline data for React, never in its HTML, so a browser that runs no script would show "Quantity 1" after plus. The same holds for Add to bag's refusal. So the pill isn't shown to a browser that runs no script (`@media (scripting: none)`), and its row adds one, as for a piece that goes in once. The bag page's plain forms change a quantity without a script.
- Old cases that pin the submit buttons change. In the old `add-to-bag.test.tsx` a case finds each button by its name, not by `name="step"`. Its two cases that draw a quantity a press before the scripts answered keep their other checks, and the quantity at its stop moves to a browser case of the store's own. The old `lib/bag.test.ts` case of twelve on sale stops at ten here, in a case of its own, and its count-not-stated check uses eight. The old `actions/bag.test.ts` case that steps the quantity by a post is left out.

## Considered options

- Plain buttons, and no pill without a script, chosen. The fewest moving parts, and nothing on the page a press can't do.
- The old submit buttons and the action's answer. Rejected: with no script the answer isn't drawn, so plus would do nothing visible, and after the scripts run React would draw the answer over HTML that showed another quantity.
- Submit buttons whose plain post redirects to `?quantity=2`, read by the page. Rejected: more code, an address for each quantity, and a canonical to keep for each, for a browser that runs no script and can change the quantity on the bag page anyway.

## Consequences

- A browser that blocks the page's script files but runs scripts sees the pill, and its buttons do nothing until the scripts arrive. Add to bag still adds one there, and the old plain-post case still passes.
- The old `bag.spec.ts` quantity case reads the bag drawer, so it waits for lesson 76. The store's own case stands in: from one to the stop, the words at each step, one add of two, and View bag.
- A plain post's answer isn't drawn for any form of the store. Add to bag's refusal with no script shows nothing: an Issue item.
- The stop shows the stall's count up to ten to anyone who presses plus or reads the page's data, where the stock line says "In stock" above five. The old store's stop shows any count. Whether batch sizes above five stay private is an Issue item.
- Ten is the storefront's rule alone. Medusa doesn't know it, so a cart written through the Store API directly can hold more. The stall still checks the stock. A rule in Medusa waits for round 4, when its routes face the internet.
