---
status: accepted
---

# The storefront is a Next.js 16 app that reads Medusa on its server

The storefront is a Next.js application in `apps/storefront`, at release 16.4.6 with React 19.3.1. Its pages read Medusa with the JS SDK, `@medusajs/js-sdk` 2.22.6, and only on the server. It imports `packages/shared` as TypeScript source, which Next.js compiles with the app. The owner chose these on 18 November 2026.

## Considered options

- Next.js 16.3.8 with React 19.2.8, the old repo's releases. Next.js 16.0.0 to 16.4.0 are open to three advisories of 22 October 2026, two of them critical (the old repo's Issue 575). Release 16.4.1 is the first with the fixes.
- Next.js 15.5.29, the older line that still gets fixes. The old repo's storefront is written for Next.js 16, so each comparison with it would be harder.
- The SDK in the browser as well. The key and the backend's address would be public, and a shopper's browser would have to reach the backend.
- Plain `fetch` on the server. Each route would need its key header, its query string and its types written by hand.
- A compiled shared package, built with tsup as in the old repo. It adds a dependency, and every check and every start would build the package first.

## Consequences

- The backend's address and the publishable key are server settings in `apps/storefront/.env.local`. No setting starts with `NEXT_PUBLIC_`, and `src/lib/medusa/sdk.ts` is marked `server-only`.
- The home page is rendered for each request, so a piece published in Admin shows on the next load. Nothing is cached yet. Round 2 decides what to cache.
- `npm run check` builds the storefront, so a page that doesn't compile or has a type error fails the pull request. The old repo's Issue 373 asks for the same.
- `packages/shared` has no build. Its `exports` field points at `src/index.ts`. The storefront's tasks in `turbo.json` depend on the shared package's typecheck, so a change in shared runs them again.
- The backend can't import TypeScript source this way. The lesson that first needs shared code in the backend decides how.
- Every Medusa read goes through the one client in `src/lib/medusa/sdk.ts`. A deadline, a schema for each answer and an error page come in round 2.
