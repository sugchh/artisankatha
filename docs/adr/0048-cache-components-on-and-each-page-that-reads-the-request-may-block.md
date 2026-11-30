---
status: accepted
---

# Cache Components on, and each page that reads the request may block

Next.js 16 has two ways to cache: Cache Components, with `"use cache"`, and `fetch`'s own cache, which its docs call the previous model. Next.js says both Cache Components and Partial Prefetching will be on everywhere in its next major release. The old store runs with both on. The owner chose Cache Components on 30 November 2026, at 17:24, so that lesson 47 can keep the catalogue's read with `"use cache"` and a tag.

- `next.config.ts` sets `cacheComponents: true` and `partialPrefetching: true`. The docs say a new project turns on both.
- Each of the nine pages reads the shopper's cookies, the address or Medusa before it draws, and none has a part to show first. So each exports `instant = false`: it may block until its reads answer, as it did before. A page moves to a static shell with a Suspense boundary when its own lesson makes it right.
- The footer's last line reads the year inside a part cached for a day (`"use cache"` and `cacheLife("days")`). The build stops on a `new Date()` that no request is waiting for.
- A read of Medusa that isn't in a cached part waits for the request (`connection()`), so no build calls Medusa. The checkout's ways to pay needed it: the build reached that read while the page's cookies waited.

## The status codes, as the owner accepted

With Cache Components the server sends the response's headers before the page's request-time code runs, so the status is 200 by then. The owner accepted on 30 November 2026, at 17:30, what follows from it, as the old store does (its ADR-100):

| Address, signed out       | Before          | With Cache Components                 |
| ------------------------- | --------------- | ------------------------------------- |
| `/products/no-such-piece` | 404, `noindex`  | 200, `noindex`, the not-found page    |
| `/checkout`               | 307 to `/login` | 200, and the browser goes to `/login` |
| `/account`                | 307 to `/login` | 200, and the browser goes to `/login` |
| `/order/confirmed/<id>`   | 307 to `/login` | 200, and the browser goes to `/login` |
| `/no-such-page`           | 404             | 404                                   |

Two browser tests in `pages.spec.ts` pin what the shopper sees: the not-found page with every robots tag saying `noindex`, and Sign in after `/checkout`.

## Considered options

- Cache Components, with each page allowed to block for now, chosen.
- `fetch`'s cache: `cache: "force-cache"` and `next.tags` inside `readStore`, with no page changed and today's status codes kept. The move to Cache Components would come later, when Next.js makes it the default.
- A `proxy.ts` now, which sends a request with no session cookie to Sign in with a real 307 before the page streams. A missing piece would still answer 200, and an expired session would still go to Sign in from the browser. Left for a later lesson (the Issue of lesson 46).
- Every page behind Suspense now. Each page's own lesson does that with its tests.

## Consequences

- The response's headers leave at once, with the preload of the font and the stylesheet. Measured on the owner's Mac on 30 November 2026, 30 loads of each build in turns, medians: the home's first byte 1.6 ms against 27 ms, and the whole page 31 ms against 27 ms. The shop and the piece's page read the same way. Lesson 47's cache shortens the whole page.
- The speed budget on both builds, at 4x: no warning on either. Seven slowed loads of the shop on each build in turns gave medians of 1,519 ms with the switch and 1,544 ms without. The home's four photographs are still preloaded from the start of its `<head>`, so ADR 0047's measurement holds.
- A page that stops at request time with `notFound()` or `redirect()` sends an empty `<body>`, and React draws it from the page's data in the browser. With JavaScript off, a missing piece and a signed-out `/checkout`, `/account` or order's page are blank. Every other page sends the same HTML as before.
- With Cache Components, Next.js keeps a few pages the shopper visited in the document, hidden with `display: none` (React's Activity). A browser test that looks a field up by its label can find a hidden page's field, so the cash journey keeps the fields the shopper sees.
- A page view on `/shop` makes the same two prefetch requests as before, and neither reads Medusa.
