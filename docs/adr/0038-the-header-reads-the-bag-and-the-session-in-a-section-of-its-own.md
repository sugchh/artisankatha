---
status: accepted
---

# The header reads the bag and the session in a section of its own

Before lesson 41 the header's account and bag were two words, Account and Bag, the same for every shopper. `DESIGN.md` asks for icons that know the shopper: the bag counts its pieces, and the account shows the first name's initial once someone is signed in (Issue 40). Both answers live in cookies and at Medusa, so the header needs a request, a cart read and a customer read on every page.

From lesson 41:

- `session-links.tsx` draws the account link and the bag. It is an async Server Component inside a `Suspense` boundary of its own. The boundary's fallback holds the same boxes, an empty 44 px place and the bag with no count, so the header is drawn first and nothing moves when the section arrives.
- The section awaits `connection()` before it reads a cookie, as the old store does.
- `readBag` and `readCustomer` are wrapped in React's `cache`. The header and the page share one cart read and one customer read in a render.
- The header reads through `readBagOrNone` and `readHeaderAccount`. A read that fails is logged by `reportFailure` with a fixed label, the error's name and Medusa's status, and the header shows no count, or the account without a name. The page stays up. A token Medusa refuses reads as signed out, and logs nothing.
- The links take URL objects, `{ pathname: "/bag" }`, as the old store's do and as the navigation's will in lesson 42.
- Every route now renders at request time. Before, only the not-found page was static. A static shell with a hole for this section comes when the store turns on Next.js's Cache Components.
- The owner chose the icons, as `DESIGN.md` draws them, in place of the words Account and Bag, on 29 November 2026.

The old tests come in, and four of their lines change, because they name the old store's modules and not what the header does:

- `session-links.test.tsx` imports `readBagOrNone` from `@/lib/data/bag`, not `@/lib/data/cart`, and makes its bag with `StoreCart`, which is this store's schema for a cart, not with the old `CartResponse`.
- `lib/data/account.test.ts` stubs `readSessionToken` from `@/lib/medusa/cookies`, where the old test stubbed `readSession`, and expects the token in `readStore`'s fourth argument as `{ authorization }`, where the old one wrapped it in `headers`. Its last case shares the read with `readCustomer`, where the old test used `readForAccount`.

## Considered options

- A section of its own with React's `cache`, chosen. The rest of the header doesn't wait, and the page's own read costs nothing more.
- Read the bag and the session in the root layout and pass them down. Every page would wait for both reads before its first byte, and the layout would read cookies for pages that don't show them.
- Count the bag in the browser, from a route handler that a client component fetches. The count would come after the page's script runs, and the cart's id would need an endpoint of its own.
- Leave the header's reads uncached. The piece's page and the bag's page would read the cart twice.

## Consequences

- A change to the bag shows in the header when the action draws the page again: `addToBag` sets the cart cookie, and `changeBagLine` calls `refresh()`. A bag changed in another tab shows after the next full load.
- A shopper with a cart cookie costs one cart read a page. A signed-in shopper costs one customer read a page.
- The not-found page renders at request time, as every other page already did.
