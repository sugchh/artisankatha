---
status: superseded by ADR 0100
---

# Cash on delivery is Medusa's own payment provider

A shopper can pay in cash when the parcel comes. The payment provider behind it is the one that Medusa brings, `pp_system_default`. It authorizes a payment session at once and moves no money. `setup-store` enables it in the region India, and the storefront names it "Cash on delivery". The owner chose this on 25 November 2026.

## Considered options

- The old store's way: a payment provider of the store's own, `pp_cod_cod`, in a module of 131 lines. It authorizes in the same way. It does more when money goes back: a refund needs the reference of a UPI transfer. It needs a module and its tests now, for work that the store doesn't do yet.

## Consequences

- The backend gets no new module. One constant in `setup-store` and one in the storefront name the provider.
- An order's payment stays authorized until the operator presses "Capture payment" on the order in Admin, when the cash has come. Admin calls it a "System payment".
- The storefront asks Medusa which providers the region offers, and shows the ones it has a name for. A second provider, for paying online, joins the same list.
- Medusa's page on payment providers names this provider `pp_system`, and Medusa 2.22.6 answers `pp_system_default`. The test `order.spec.ts` fails if an upgrade changes the id.
- The storefront's server places an order with the Store API's own calls: the address, the shipping method, the payment session, then the cart's completion. Medusa completes a cart once, so a second request gets the same order. The old store does it in one request to a route of its own.
- Nothing limits a cash order yet. The old store refuses one above 5,000 rupees, and calls the shopper before the parcel leaves. An Issue keeps both.
- The question comes back with refunds. If a refund in cash or by UPI needs its own record, the store gets its own provider then, and this record is superseded.
