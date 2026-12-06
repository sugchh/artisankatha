---
status: accepted
---

# A refusal carries a shared code, which the storefront reads back from its status and its words

Until lesson 72 the seed's pieces have no managed stock, so Medusa adds any number of a piece to a cart. Lesson 72 gives each piece the old catalogue's stock. Medusa's own cart check then refuses a piece beyond stock with 400, its type `not_allowed`, its code `insufficient_inventory` and the words "Some variant does not have the required inventory". The storefront must tell the shopper why in plain words, and later lessons add refusals of the store's own: a rate limit, Register's taken email, the payment hold.

- The shared package holds one table, `ERROR_CODES`: each code with its HTTP status and the sentence a shopper reads. The old store's table and words come one code at a time, in the lesson that first needs each.
- The backend's error handler (`src/lib/errors.ts`, set in `src/api/middlewares.ts` as Medusa's docs show) answers an error that carries one of the table's codes with the table's status, the code and the table's words. Medusa's own stock error carries such a code, so it gets the shared words too. Every other error goes on to Medusa's own handler unchanged.
- The Medusa JS SDK's `FetchError` keeps an answer's status and message and drops its body's `code` (js-sdk 2.22.7, `normalizeResponse`). The handler writes the table's words as the message, so the storefront reads the code back from the status and the message: `errorCodeOf` in the shared package, `refusalCode` in the request wrapper. This is the old store's ADR-113.
- A refusal is logged on one line by fixed labels: the code, the status, the method and the route's pattern, never the path.

## Considered options

- One shared table, read back from the status and the words, chosen.
- Reading the body's `code` by calling the cart routes through the SDK's `client.fetch` and parsing the error's body. Rejected: every write would leave the SDK's own methods, which the storefront uses for every write since lesson 10.
- Matching Medusa's own wording in the storefront. Rejected: Medusa can change its wording in any release, and the shopper would read a sentence written for developers.

## Consequences

- A code's words are its identity on the way back. Changing a code's words changes the table only, and both apps follow.
- The old `errors.unit.spec.ts` comes with Sentry, which the handler raises 5xx errors in. Until then, the old `http/bag.spec.ts` checks the handler at the HTTP seam.
