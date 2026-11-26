---
status: accepted
---

# Every package of Medusa sits in the root's node_modules

On 26 November 2026 pull request 79 moved Medusa to 2.22.7. Its check passed, and after the merge Admin's page no longer opened: Vite couldn't resolve `@medusajs/draft-order/admin`. In the bot's lockfile 74 of Medusa's packages sat under `apps/backend/node_modules`, and the two plugins that Medusa loads by default sat inside the folder of `@medusajs/medusa` itself. Before the update every one of them sat at the root.

Admin's page is built from the backend's folder. It imports each plugin by name, and a plugin imports Admin's own packages, such as `@medusajs/admin-sdk`. Those lookups work only while all of these packages sit in one `node_modules`. The same layout made pull request 73 fail (ADR 0016). The check missed it, because no test opens Admin's page.

## The rule

The lockfile keeps every `@medusajs/*` package at `node_modules/@medusajs/<name>`. `scripts/medusa-at-the-root.test.mjs` holds that in `npm test`, and prints each package that sits elsewhere.

## How Medusa is updated

An `npm install` over a lockfile that has the old versions at the root puts the new versions into the workspace. Dependabot's pull requests for the `medusa` group have that layout, so they fail this test. The owner then builds the lockfile again:

1. Take `main`'s lockfile, which has Medusa at the root.
2. Remove Medusa's entries from it.
3. With the new versions in the two `package.json` files, run `npm install --min-release-age=7`.

npm places the new versions at the root, and every other package keeps its version. On 26 November the result held the same 1,328 files as the bot's lockfile, each with the same hash, in other folders.

`--min-release-age=7` is the cooldown of ADR 0014 for an install by hand. Without it, a first try moved five packages to versions that were one and two days old.

## Considered options

- Name the two plugins in the backend's `package.json`. npm then put them at the root, away from `@medusajs/admin-sdk` in the backend's folder, and Admin's page failed on that import.
- `npm dedupe`. It removed duplicate versions and left Medusa's packages where they were.
- A new lockfile from nothing. Every package would move to its newest version at once, unread.
- Take Medusa out of Dependabot, as the old repo updates npm by hand. The bot's pull request still tells the owner that a version is out, and links its release notes.

## Consequences

- A pull request from Dependabot for Medusa fails the check until the lockfile is built again, on its branch or in a pull request of the owner's.
- The test reads the lockfile. It doesn't open Admin's page. A browser test should.
- `min-release-age` is on the command, and not yet in `.npmrc`.
