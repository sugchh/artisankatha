---
status: accepted
---

# The catalogue is cached under two tags, and a route with a secret drops them

Before lesson 47 the storefront asked Medusa twice for every request to the home, the shop and a piece's page: the region, then the pieces (Issue 30). ADR 0048 switched on Cache Components so that these reads could be kept with `"use cache"`.

- The three reads in `lib/data/pieces.ts` are kept for an hour (`cacheLife("hours")`), one entry for each argument, and shared by every shopper. The newest pieces and a piece by its handle carry the tag `catalog`. The region carries `settings`. On 30 November 2026 an expired `settings` also expired the catalogue's entries, which read the region inside; Next.js's docs don't say so. These are the old store's two tags (its ADR-56).
- `listPieces` and `readPiece` wait for a request (`connection()`) before the cached read, so no prerender asks Medusa, at the build or for a prefetch. The old store has the same rule.
- A cached read takes a number or a handle, and no cookie or token. So no shopper's data can reach an entry, and `pieces.test.ts` checks that no read sends headers.
- `CACHE_TAGS` lives in `packages/shared`, for the backend's call in lesson 48. The body's schema stays in the route, since zod comes to the shared package with slice 60.
- React's `cache` around `readPiece` is gone. A cold piece's page read Medusa once without it (measured on 30 November 2026), since its title and its page take the one entry.
- The card's link prefetches again, as Issue 30 planned. On a warm shop the browser fetched 7 to 9 shells and trees, against 2, and none of them reached Medusa.

## The route, and its secret

`POST /api/revalidate` takes `{ "tags": [...] }` with one or more of `CACHE_TAGS`, and calls `revalidateTag(tag, { expire: 0 })` for each, then answers 204. A body of any other shape gets 400. `{ expire: 0 }` makes the next request read afresh. The `"max"` profile would answer that request with the old page while it refreshed, as the old store's ADR-108 found.

The old store's route has no secret: Caddy answers 404 for it on every public host. The new repo has no Caddy until round 4, so the owner chose on 30 November 2026, at 19:35, a secret in a header:

- The caller sends `Authorization: Bearer <REVALIDATE_SECRET>`. The route hashes what it got and what it expects with SHA-256 and compares the two with `timingSafeEqual`, so the time it takes tells a caller nothing. A request without the secret gets 401 before its body is read.
- `REVALIDATE_SECRET` is a server value of 32 characters or more, required at every start (`env.ts`). `.env.example` holds a development value, as the backend's holds `JWT_SECRET`. The browser tests' stack starts with `APP_ENV=development`, so it reads that value.
- A header and not the address: the Pages Router example in Next.js's ISR guide puts its secret in the query, where a server's access log keeps it.

These tests change, and this ADR is their reason:

- The old `route.test.ts`: `post()` sends the secret, and a third case refuses a caller without it, before the body.
- The old `env.test.ts`: the production values, the names that `stubProcessEnv` sets, the development case's expected server values and the list of missing settings each gain `REVALIDATE_SECRET`. A new case refuses a short secret and never prints it.
- `request.test.ts` sets `REVALIDATE_SECRET` beside the other required values.

## Considered options

- `"use cache"` with two tags and a route with a secret, chosen.
- The route without a secret, as the old store. Anyone who reaches the storefront could expire the catalogue at every request until round 4's Caddy hides the route.
- A tag for each piece. The old store's ADR-56 rejected it: at tens of pieces one expiry re-reads every page cheaply.

## Consequences

- A warm request to the home, the shop or a piece's page reads Medusa no times, against 2. The whole page took about 10 ms against about 42 ms, at the median of 30 loads on a laptop.
- A change in Admin shows within the hour, or at the next request after something posts the route. Lesson 48 makes the backend post it.
- A handle that Medusa doesn't have costs one read and one entry. A script that asks for made-up handles still makes the storefront ask Medusa: Issue 30 keeps the rate limit.
- The entries live in the storefront's memory. A restart or a new deploy empties them.
- Measured on 30 November 2026: under `npm run dev` a hard reload read afresh, and a normal reload took the entry. A production build took it for both.
