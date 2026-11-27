---
status: accepted
---

# The storefront checks its settings at start, and a build needs only the public ones

Until lesson 28 the storefront read each setting when a request needed it. A missing publishable key showed up as an error on the first page that called Medusa, and the photographs' address was written into `next.config.ts` (Issue 26).

Now `apps/storefront/src/lib/env.ts` is the one place that reads `process.env`. It reads every setting once and checks each one's shape with zod. A build needs only the public values, which Next.js writes into the pages: `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_MEDIA_URL`. A server start needs the backend's address and the publishable key as well. `src/instrumentation.ts` reads the settings as the server starts, and one refusal lists every missing or wrong value by name, never by value. In production the two public addresses must be https on a public host. In development, a value that `.env.local` doesn't set comes from `.env.example`, so a fresh clone builds and starts. Production has no such fallback.

This follows the old repo's ADR-82. The owner chose it, and zod for the checks, on 27 November 2026.

## Considered options

- Read each value on first use, as before. A store with a missing key starts and looks fine until a shopper opens a page.
- Check every value at build as well. The build would need the secrets, and a Docker image would carry them.
- Hand-written checks with `URL.canParse` and regular expressions. About 20 more lines to keep, and two styles of checking once the backend uses zod.

## Consequences

- `next dev` prints the refusal and stops. `next start` prints it, keeps listening and answers 500 to every request (Next.js 16.4.6, tried on 27 November 2026). Round 4's health check catches the second case.
- `next.config.ts` checks the two public values as a build does, in every phase, and builds the photographs' address from `NEXT_PUBLIC_MEDIA_URL`: one folder, `/static/`, of that origin.
- Two settings start with `NEXT_PUBLIC_`. That replaces the line of ADR 0003 that said none did. Both are addresses that the pages show anyway.
- `turbo.json` passes `APP_ENV` to the build and counts `.env.local` among its inputs. A changed local file, or `APP_ENV=production`, gives the build a hash of its own, so Turborepo can't replay a build made with other values.
- The storefront names zod 4.6.6, the version that Medusa installs. When Medusa moves to another zod, the storefront moves with it in the same pull request.
- The old `lib/env.test.ts` comes in with 14 cases skipped for slices 33, 55, 79 and 82 (ADR 0011). Three cases of this store's own test the four settings it has today.
