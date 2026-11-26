---
status: accepted
---

# The pre-push hook guards main while the repo is private

GitHub can refuse a push to `main` with a ruleset or a branch protection rule, but not on this repo. On GitHub Free both answer 403 for a private repo: "Upgrade to GitHub Pro or make this repository public to enable this feature." The owner chose on 26 November 2026 to keep the repo private, and to guard `main` with a git hook on the Mac.

`.githooks/pre-push` reads the refs that a push would change. It refuses the whole push when one of them is `main`, `master` or `develop`, for an update or a deletion, before it runs anything. `master` and `develop` are refused as in the old repo, so that no second trunk starts under another tool's default name.

For each other branch in the push, the hook first runs `npm run check:clean`. `scripts/check-clean.sh` clones the repo into a temporary folder at that commit, refuses a Node other than the one in `.nvmrc`, and runs `npm ci` and `npm run check` there. So a file that git ignores on this Mac, such as `apps/storefront/.env.local`, `apps/backend/.medusa/types` or the Turborepo cache, can't make the check pass here and fail on GitHub. The old repo has run this check since its ADR 0086, written after a typecheck passed on a Mac and failed on GitHub for that reason. A deleted branch and a tag run no check.

The old store's tests come in: `scripts/pre-push.test.sh` and `scripts/check-clean.test.sh`. One line changes: the hook's path, `.githooks/` in place of `.husky/`, which pins how the old repo installs its hooks (ADR 0011, ADR 0012). Five cases of `pre-push.test.sh` are for a `v*` tag, which the release-tag check of slice 83 handles (Issue 64). A shell test has no `it.skip`, so they wait in two `if false; then # slice 83: …` blocks, and the test's last line counts them. `scripts/check-skips.mjs` reads JavaScript tests only, so `CONSTRAINTS.md` counts these five by hand.

## Considered options

- Make the repo public. Rulesets and secret scanning would cost nothing, and GitHub itself would refuse a push to `main`. The owner keeps the store's code private.
- GitHub Pro, which the 403 names, costs a fee each month. Its ruleset would hold for every clone and every tool.
- A hook that refuses `main` and checks nothing. A push would take no extra time, and a red check would show up on GitHub minutes later.
- `npm run check` in the working folder in place of a fresh clone. Turborepo's cache makes it faster, and a file that git ignores can make it pass.

## Consequences

- A push of a branch waits for `npm ci` and `npm run check` in the clone: about 35 seconds on the owner's Mac on 26 November 2026.
- A push needs the Node of `.nvmrc` in the terminal, or it stops. On an npm older than the 11.19 that `package.json` asks for, npm refuses to run the script, and `check:clean` refuses any Node but the one in `.nvmrc`.
- The hook runs on this Mac only. `git push --no-verify` skips it, and a clone where `npm ci` hasn't run has no hooks. GitHub refuses nothing: a commit made on GitHub's website can still go to `main`.
- `npm run check:clean` runs `npm run check` only. The backend's tests on Postgres still run on GitHub alone.
- No package is added.
