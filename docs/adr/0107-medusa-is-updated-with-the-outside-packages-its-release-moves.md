---
status: accepted
---

# Medusa is updated with the outside packages its release moves

On 12 December 2026 the store moved from Medusa 2.22.7 to 2.23.1. Three of the four entries in `audit-exceptions.json`, the React Router advisories, would have ended on 15 December, and Medusa 2.23 pins the fixed React Router. It also fixes Issue 42: Medusa 2.22.7 deleted a cart's line whatever cart the address named, and 2.23.1 answers 404.

## How Medusa is updated, from now on

ADR 0017's recipe, with one more removal in its second step:

1. Take `main`'s lockfile.
2. Remove Medusa's entries from it, and the root entries of every outside package that the release notes say moved to a new version. For 2.23.0 that was React, Express, Vite, zod, React Router, TanStack Query and Table, i18next, Tailwind and OpenTelemetry.
3. With the new versions in the `package.json` files, run `npm install`. `.npmrc` holds the 7-day cooldown.

The course's `tools/drop-medusa-from-lockfile.mjs` does step 2 when the moved packages are named after the command.

Without the second removal, npm kept React 18 and Express 4 at the root, where Medusa 2.22.7 had left them, and the Lighthouse CI workspace still asks for Express 4. Medusa 2.23 asks for React 19 and Express 5, so npm put `@medusajs/medusa`, the two plugins and the test utilities into the backend's folder, and copies of `@medusajs/utils` into six packages. `scripts/medusa-at-the-root.test.mjs` names each one. With the old entries gone, Express 5 and React 19 take the root, Lighthouse keeps its Express 4 in its own folder, and every Medusa package sits at the root again.

## 2.23.1, not 2.23.2

2.23.2 adds `@medusajs/bundler`, which reaches `tar` 7.5.24 through `@vercel/nft` and `@mapbox/node-pre-gyp`. Every `tar` 7 carries 21 high advisories, the fix is `tar` 8.0.2, and `node-pre-gyp`'s newest release still asks for `tar` 7. On 2.23.2 the check would stop on all 21. 2.23.1 has no bundler, and it already holds the React Router fix and the line check. The store moves to 2.23.2 or later once `node-pre-gyp` takes `tar` 8, or Medusa drops it.

## What else moved

- zod goes to 4.6.7 in the storefront and the shared package, as the release notes ask of a project that names zod, so one copy serves both apps and Medusa.
- Express 5 types an error handler's answer as `unknown`, so `src/lib/errors.ts` calls Medusa's handler and returns, where it returned the call.
- The dompurify advisory stays: `@medusajs/cloud` pins 3.4.17 in 2.23.1 and 2.23.2. Its exception now ends on 15 January 2027.

## How it was checked

The whole check, the integration suite (15 files, 115 cases), a case in `whose-cart.spec.ts` that failed on 2.22.7 and passes on 2.23.1, and Admin's page in a browser: its sign-in, products, orders, locations and regions, with no failed request and no console error.

## Considered options

- Dependabot's pull request 115 as it stands. Its lockfile has the layout above, so it fails the root test, and it predates the fix in this recipe.
- 2.23.2 with 21 exceptions for `tar`. The store never unpacks an archive, so none of them can be reached today, but 21 entries hide the next real advisory.
- An npm override that puts `tar` 8 under `node-pre-gyp`. It changes a package's tested major behind its back.
- New dates for all four exceptions and no update. Admin would keep React Router 7.18.2, and the line check would still wait.
