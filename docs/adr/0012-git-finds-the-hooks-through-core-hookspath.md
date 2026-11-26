---
status: accepted
---

# Git finds the hooks through core.hooksPath

git runs a hook from the folder that its setting `core.hooksPath` names. This repo keeps its hooks in `.githooks/`, and the root's `prepare` script points the setting there: `[ ! -e .git ] || git config core.hooksPath .githooks`. npm runs `prepare` on `npm install` and `npm ci`, so a fresh clone gets the hooks with its first install. Where no `.git` exists, as in a container's build, the script does nothing. The owner chose this on 26 November 2026.

Two hooks run at a commit:

- `commit-msg` takes a subject of the form `<type>: <short description>`, with the six types of the git workflow skill: feat, fix, refactor, test, docs and chore. git's own merge, revert, `fixup!`, `squash!` and `amend!` subjects pass.
- `pre-commit` runs `scripts/check-staged-secrets.sh`. It refuses a staged environment file and an added line shaped like a key. It refuses a Razorpay test key id too, since the floor of `CONSTRAINTS.md` allows no key in a commit. The integration tests' setup holds a stand-in key, so that folder is exempt, as test files are.

The old store's tests for both hooks come in. One line changes: the hook's path in `scripts/commit-msg.test.sh`, `.githooks/` in place of `.husky/`. That line pins how the old repo installs its hooks, not what a hook does.

## Considered options

- husky 9.1.7, as the old repo has since 28 October 2026. It writes the same setting, to a folder of its own, and runs each hook file with `sh`, so the files need no executable bit. It is a package for one line of git config. The old repo's ADR 0086 turned husky down for that reason. The old repo moved to husky on 28 October 2026 to follow the git workflow skill, which names it.
- A hook that runs Prettier and the tests on every commit, as the old repo's does. The check runs both before a merge, and a commit stays fast.

## Consequences

- git runs a hook only when its file may be executed. git keeps that bit in the repo, and `scripts/hooks.test.mjs` fails when a hook loses it.
- `git commit --no-verify` skips both hooks. A commit made on GitHub's website skips them too.
- `ci:` and `style:`, which round 1 used, are refused. A change to the workflow is `chore:`.
- No package is added.
