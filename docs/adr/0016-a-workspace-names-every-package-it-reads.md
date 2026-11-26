---
status: accepted
---

# A workspace names every package it reads

npm installs the packages of all three workspaces into one `node_modules` at the repo's root, where it can. A workspace then finds a package there whether or not its own `package.json` names it. npm decides which packages land at the root, and an update can change that.

On 26 November 2026 an update did. Dependabot's pull request 73 moved Medusa from 2.22.6 to 2.22.7. In its lockfile `@medusajs/types` sat in `apps/backend/node_modules`, and no longer at the root. The storefront reads that package through the SDK: 114 of the SDK's type files import it. The SDK lists it under its own `devDependencies`, and npm doesn't install those for a project that uses the SDK. With the package out of reach, TypeScript gave every Medusa type the type `any`. The build stopped at two lines only, where a callback's parameter had no type of its own. The storefront's code hadn't changed.

## The rule

A workspace's `package.json` names every package that its code imports, and every package whose types its code reads through another package. A package read for its types alone is a `devDependency`.

The storefront names `@medusajs/types` at the version of `@medusajs/js-sdk`. `scripts/storefront-types.test.mjs` holds that in `npm test`. It fails when the name is gone or the two versions differ. Dependabot's `medusa` group matches `@medusajs/*`, so the bot moves both in one pull request.

Medusa's page for the SDK installs the two packages together, and Medusa's own Next.js starter lists `@medusajs/types` under `devDependencies`.

## Considered options

- Push a commit to the bot's branch that adds the package there. That one pull request would pass, and `main` would keep the gap for the next update. Dependabot also stops rebasing a pull request once someone else has pushed to it.
- Install with `install-strategy=linked`, which npm's docs recommend for finding packages that nobody declared. On `main` it gives the same two errors as the bot's pull request, and that makes it a good way to see the failure. It can't be the repo's layout: with the storefront's new line the check still fails under it, because the import sits in the SDK's files and the SDK doesn't declare the package.
- Leave it, as the old repo does. Its storefront names the SDK alone and finds the types at the root. It updates npm packages by hand, so its layout rarely moves.

## Consequences

- The storefront's `package.json` has one more line. The lockfile has three changed lines: the new one, and two that npm rewrote. Pull request 74 had written `^5.1.1` for vitest where each `package.json` says `5.1.1`.
- The line works because npm puts the package at the root, beside the SDK. The gap itself is in the SDK, and only Medusa can close it.
- An SDK update without its types fails `npm test` with one line, before the build runs.
- The test covers this one pair. No command yet compares each workspace's imports with its `package.json`. A scan by hand on 26 November found one more name, `server-only`. Next.js answers that import itself and calls the package optional, and it isn't installed.
