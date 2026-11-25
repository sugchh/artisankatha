---
status: accepted
---

# Medusa's prices decide what delivery costs

The store has one shipping option, "Standard delivery", for anywhere in India. It holds two prices in rupees: 99, and 0 for a cart whose pieces come to 1,500 or more. Medusa picks one of the two from the cart, and the storefront shows the price that Medusa answers. The workflow `set-up-delivery` makes the option with the two prices, and the operator can change them in Admin. The owner chose this on 24 November 2026.

## Considered options

- The old store's way: the two numbers in a business record in the code, and a fulfilment provider of the store's own that works the fee out. A change of the fee is then a pull request with a review. It needs a module, and the backend would have to import `packages/shared` first.
- The fee in the storefront. A request to Medusa could then order without it, and the two would have to agree.

## Consequences

- The operator changes the fee in Admin, under Locations & Shipping, without a pull request. Nothing records who changed it.
- The checkout reads the fee with the cart, so a change shows at the next view of the page.
- Medusa 2.22.6 works the price out from the cart each time. A price that a request sends with the shipping method is ignored, and the method's price follows the cart's quantities.
- The storefront adds the fee to the pieces to show a total. The order's total will be Medusa's own.
- `set-up-delivery` is one workflow, so a step that fails undoes the steps before it. A store that has a shipping option keeps the one it has: a second run of `setup-store` changes nothing.
- Medusa's own fulfilment provider, `manual_manual`, books no courier. The courier comes in round 3 and takes the place of this provider.
- The Store API shows a stock location's address to anyone who has the publishable key and a cart. So the location in git has a made-up address, and an Issue keeps the question for the real one.
- The prices say nothing about GST yet. Round 3 decides whether the fee includes it.
