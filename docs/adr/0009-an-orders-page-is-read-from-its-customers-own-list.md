---
status: accepted
---

# An order's page is read from its customer's own list

A shopper opens an order at `/order/confirmed/<the order's id>`. The storefront's server asks Medusa for the signed-in customer's own orders, filtered by that id (`GET /store/orders?id=…` with the customer's token). Medusa answers the order to its customer, an empty list to another customer, and 401 to nobody. The owner chose this on 25 November 2026.

## Considered options

- Read the order by its id alone (`GET /store/orders/:id`), then compare its customer with the shopper. Medusa answers that call to anyone who has the id, so one forgotten comparison shows an address and a phone number to a stranger.
- No id in the address, and the customer's newest order. The id stays on the server. A second order hides the first one, and a refresh can show another order than before.
- The old store's way: the order's number in the address, and a signed link in a cookie that names the order. It needs a route and a secret at the backend. Round 3 builds the link for the order email.

## Consequences

- Medusa holds the rule of whose order it is. The test `order.spec.ts` asks as the customer, as another one and as nobody, and fails if an upgrade changes the answer.
- Another customer's order and an order that doesn't exist get the same page, 404. A visitor with no session goes to Sign in.
- The order's id stands in the address bar and in the browser's history. It opens nothing in the storefront without its customer's session. It opens the order at Medusa's Store API for anyone who reaches that API with the publishable key. Issue 52 closes that call at the backend.
- Medusa's list takes whole parts of an order (`*items`), and drops a field such as `items.title` with no error. So the read takes the whole parts, and `toOrder` stops when one is missing. The page gets only the fields of `Order`.
- The same read serves the account's list of orders in round 3.
