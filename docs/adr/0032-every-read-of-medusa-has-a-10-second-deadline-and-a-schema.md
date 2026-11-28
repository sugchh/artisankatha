---
status: accepted
---

# Every read of Medusa has a 10-second deadline and a schema

Until lesson 36 each page read Medusa through the SDK's own methods, such as `store.product.list`. Node's `fetch` waits up to five minutes for the headers of an answer. So a backend that accepted the connection and then said nothing held the page: on 28 November 2026 the shop on `main` was still waiting when `curl` gave up at 40 seconds. And a page took Medusa's answer on trust: the SDK's types say what the answer should hold, and nothing checks it.

From lesson 36 a read goes through `readStore(schema, path, query)` in `apps/storefront/src/lib/medusa/request.ts`. It calls the SDK's `client.fetch` with `AbortSignal.timeout(10_000)`, and then `schema.parse` on the answer. A late answer rejects with a `TimeoutError`, and an answer of another shape with a `ZodError`. Either one reaches the page's error page. The schema keeps only the fields it names. The old repo's wrapper does the same (its `request.ts`).

Ten seconds is the old repo's number. Its ADR-99 measured more than five seconds for a cold backend's first reads. A write has no deadline: Medusa would go on with it while the shopper read that it failed.

## Considered options

- The SDK's `client.fetch` with a signal, chosen. `store.product.list(query, headers)` is `client.fetch("/store/products", { query, headers })` in `@medusajs/js-sdk` 2.22.7, so the request is the same one, with the same publishable key. The `building-storefronts` skill asks for the SDK's own method for a built-in route, but those methods take no signal.
- A deadline for every `fetch` of the process, through undici's global dispatcher. It would reach Next.js's own requests too, and Node's `fetch` reads it only through an internal symbol.
- No deadline, and a schema only. A stalled backend would still hold the page.

## Consequences

- A `fetch` with a signal is not shared by Next.js within a request (Next.js's `fetch` reference, "Memoization"). A piece's page asks for its piece twice, for the title and for the page, so lesson 36 wraps `readPiece` in React's `cache`. Measured with the backend's log: 2 reads for a piece's page on `main`, 4 with the wrapper alone, 2 with `cache`.
- The old test of the deadline waited on real time and failed under load (the old repo's Issue 622). Here it runs on Vitest's fake clock, with a stand-in for `AbortSignal.timeout`, since the fake clock doesn't move Node's own timer. It still proves what the old case proves: a stalled read rejects with a `TimeoutError`, and the wrapper asks for `READ_DEADLINE_MS`, 10,000 ms. It also proves that the read still waits at 9,999 ms. The file loads the wrapper once, in a hook with 30 seconds of its own, and one test server answers one path and stalls on the rest. On 28 November 2026 it passed 20 runs of 20 in two copies at once while four other processes held the CPU.
- The bag's, the checkout's, the order's and the account's reads still call the SDK's methods until lesson 37 moves them (Issue 14).
