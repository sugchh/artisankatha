---
status: accepted
---

# One repo with npm workspaces, and Turborepo runs its tasks

The backend and the storefront will share rules, such as how a price reads. Both apps and the shared code live in this one repo as npm workspaces: `apps/*` for what runs, and `packages/*` for what the apps import. Turborepo runs each workspace's `typecheck` and `test` scripts, and keeps their results, so a task whose files haven't changed doesn't run again.

## Considered options

- One repo for each app. A change to a shared rule would need a pull request in each repo, and the copies could differ in between.
- pnpm workspaces. The old repo uses npm, and this repo already has npm's lockfile.
- No Turborepo until there are two workspaces. One command and a cache already help with one workspace, and the config is seven lines.

## Consequences

- `npm run check` checks the format, the types and the tests of every workspace. The workflow runs it on every pull request.
- `turbo` has to know the package manager, so `devEngines.packageManager` in the root `package.json` says npm 11.19 or later. Node 24.20 is the first to bring it, so `.nvmrc` names 24.22.
- `packages/shared` has no build step and no `exports` yet. It gets both when an app first imports it.
- A new workspace joins the check when its `package.json` has a `typecheck` and a `test` script.
