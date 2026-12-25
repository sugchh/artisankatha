---
status: accepted
---

# Register counts its tries by address and by email, in Redis

Since lesson 85 the backend checks Register's body, but nothing counts how often one caller tries. A script could try a password list against Register, or make accounts all day. The old store counts every account request in Redis, ten an hour by the shopper's address and ten by the email (its ADR-33 and ADR-226), and lesson 86 brings that across.

- `apps/backend/src/lib/rate-limit.ts` holds the old store's table of nine rows. Each row is a fixed window: the first hit starts it, every hit adds one, and every hit past the limit is refused until the window ends. Register counts the two `account_request` rows now. Sign-in brings its own two next, then the delivery check and the payment attempts. The old unit test reads every row, so all nine come now. The three that count an address's payments have ADR 0210's numbers.
- One hit is one Redis transaction: `INCR` adds one, `PEXPIRE` with `NX` gives the key its expiry on the first hit only, and `PTTL` says what is left. Redis runs the three together, so a burst sent at once can't slip past the count, and no counter lives without an expiry.
- A key is `rl:<row>:<sha256 of the subject>`, so a glance at Redis shows no address or email. The hash has no secret, so someone who can read Redis can still guess an address back (Issue item 4).
- `requireRegistration` counts first, before the password rule and the check for an existing account, so a refused try counts too. It counts the address, then the email. Over either limit, the answer is 429 `rate_limited` in the shared words, with a `Retry-After` header in seconds. The new `Refusal` error in `lib/errors.ts` carries that number to the error handler.
- The address comes from one header, `x-ak-client-ip`. The storefront's server sets it from the edge's `x-ak-edge-ip`, or sends `unknown`. The backend reads no other header and never the socket, which is the storefront's. An address that isn't one is `unknown` too, so a made-up value opens no bucket of its own. An IPv6 address counts by its /56 network, as the old store's ADR-214 has it, so moving through one's own network opens no new bucket either.
- On your Mac and on GitHub no edge exists yet, so every shopper is `unknown` and shares one bucket of ten an hour. The tests send an address of their own under the header, and the browser tests empty their Redis database at each start. Until round 4's edge strips the header from outside callers, anyone who can reach the backend can choose their own address (Issue item 1).
- With Redis down, a try is refused within a few seconds, and Register says it failed. The client stops after one retry and two-second timeouts, not ioredis's twenty retries.
- `ioredis` 5.11.1 becomes the backend's own dependency, chosen by the owner on 8 December 2026. Medusa already installs that version, and the old store pins it. Medusa offers no Redis connection a route can borrow, and its cache module has no atomic count.
- Register's page says "That's a lot of tries. Wait up to an hour, then try again." above the form, in the failure's place, with the form filled in again. The owner chose those words on 8 December 2026. The shared words say "a moment", and the window is an hour. The storefront doesn't read `Retry-After`: the SDK's error keeps only the status and the message.
- The old `rate-limit.unit.spec.ts` and integration `rate-limit.spec.ts` come whole. One unit case waits for Sign in's limit (slice 52), which brings `forgetSignIn`. The old storefront `client-ip.test.ts` comes whole too, with an empty `server-only`, as in ADR 0089.

## Considered options

- Redis fixed windows, as the old store. Chosen.
- A sliding window, or a token bucket. Rejected for now: smoother, but more Redis work for each try, and the old tests pin fixed windows.
- Count by email only until the edge exists. Rejected: the old store counts both, and production needs both from the first day.
- The minutes left on the page, read from `Retry-After` through a plain fetch. Rejected by the owner: about 25 more lines for a number the shopper rarely needs.

## Consequences

- A script gets ten tries an hour per address and per email, then 429s.
- Ten refused tries lock one email out of Register for an hour. Someone who knows a shopper's email can do that on purpose (Issue item 6).
- Admin's invite acceptance goes through the same count, under `unknown`.
- The old store answers its own 429 as a failure and reports each try. Filed as sugchh/artisankatha-labs#673.
