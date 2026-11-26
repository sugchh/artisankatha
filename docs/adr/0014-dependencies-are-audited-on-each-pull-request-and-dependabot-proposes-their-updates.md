---
status: accepted
---

# Dependencies are audited on each pull request, and Dependabot proposes their updates

The store installs about 1,475 packages that other people write. `CONSTRAINTS.md` says that no advisory of high severity or above stays open, and until now no command checked it. Two rules make it a check.

## The audit stops a pull request

Before `npm ci`, the workflow runs `node scripts/check-audit.mjs`. The script runs `npm audit --json --package-lock-only`, and fails the check for each advisory of high or critical severity, unless `audit-exceptions.json` names it with an end date that hasn't passed. An audit that can't reach the registry fails the check too. Moderate and low advisories don't stop it: an Issue holds their triage.

An exception names the advisory's id, the package and its path, the reason, the owner and the day it ends, as `CONSTRAINTS.md` asks of every exception. On the day after it ends, the check stops again, and the advisory is triaged once more.

The old repo rejected a gate like this in its ADR 0003, because a gate "could block every merge on a transitive advisory with no fix". On 18 November 2026 that happened to this store's lockfile: a picomatch advisory that no version fixed gave 118 high findings, until GitHub withdrew it the same day. An exception with an end date lets the work go on, and the date brings the decision back.

The audit runs in the workflow and not in `npm run check`. Its answer depends on the registry's advisories on the day it runs, so `npm run check` would give two answers for one commit, and the push hook would need the network for a second reason.

## Dependabot proposes updates

`.github/dependabot.yml` asks GitHub's bot for version updates, as the owner chose on 26 November 2026.

- For npm, every Monday at 09:00 in India: one grouped pull request for Medusa's packages, which move together, and one for every other package. Majors stay with the owner, since a major needs reading and often a lesson.
- For the workflow's actions, one grouped pull request a month. Dependabot's alerts don't cover an action pinned to a commit, so this is how a pin gets its fixes, as in the old repo's ADR 0341.
- Dependabot proposes a release once it is 7 days old, so others have a week to find a broken or hijacked release. A security update doesn't wait.
- A bot's pull request runs the same check as any other, with a read-only token and no secrets, and the owner merges it the same way.

`package.json` names `"packageManager": "npm@11.19.1"`, because Dependabot reads that field to choose its npm. Without it, Dependabot would write the lockfile with npm 12, since the lockfile's version is 3. It doesn't read `devEngines`.

The owner switches on Dependabot's alerts and security updates in the repo's settings. An alert reports a new advisory on `main` between pull requests, and a security update proposes its fix at once.

## Considered options

- No gate, and Dependabot's alerts alone, as in the old repo's ADR 0003. The rule in `CONSTRAINTS.md` would stay a wish.
- `audit-ci` or `better-npm-audit` for the gate. Each is a dependency, and the script is 32 lines that the owner can read.
- GitHub's dependency review action, which checks what a pull request adds. A private repo needs GitHub Advanced Security for it.
- Dependabot for the actions alone, with npm upgraded by hand, as in the old repo's ADR 0341.
- Renovate, which the old repo also rejected. It needs an app of its own.

## Consequences

- A pull request can fail for an advisory published after its last commit. The bot's update fixes it, or an exception with an end date.
- Up to two npm pull requests each Monday, and one a month for the actions. Each runs the check, about 3 minutes, and again after each rebase.
- Medusa's pull request comes as a group, so one review covers its six packages. A group can't merge one package without the others.
- No package is added.
