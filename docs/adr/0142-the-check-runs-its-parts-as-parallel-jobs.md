---
status: accepted
---

# The check runs its parts as parallel jobs

Pull request 300's green check took 48 minutes in one job: the install 0.7, `npm run check` 2.0, the backend's tests 11.8, the browser tests 10.4 and the speed budget 21.9. Pull request 298's took 40. Each part waited for the one before it, though none reads what another writes. The repo is public, so GitHub's standard runners cost it nothing, and a check of parts at the same time waits for its slowest part instead of the sum.

The owner chose on 19 December 2026 that the check runs as jobs at the same time, each on a runner of its own, in `.github/workflows/ci.yml`:

- `scope` runs first: the Scope step of ADR 0129 and the audit of ADR 0014, so no job installs a package before the audit passes. Every other job waits for it and reads its two outputs.
- `quick` runs `npm run check`.
- `backend` runs the backend's tests in two shards, with Jest's own `--shard=1/2` and `--shard=2/2`. Jest splits the test files by a hash of each path: pull request 300's files come to 766 and 686 seconds of test time.
  On 25 December 2026 the owner chose six shards, `--shard=1/6` to `--shard=6/6`. Pull request 376 brings the backend to 61 test files and some 87 minutes of test time, by the 38 files that ended and an estimate from the size of the rest. Two shards both met the job's 20 minutes, with no test failed. In six the fullest shard comes to about 10 minutes, and the longest file, `refunds.spec.ts`, takes nearly that alone, so more shards would end no sooner.
- `browser` runs the browser tests in four groups of Playwright's projects: `phone`, `laptop`, `bag revalidate pause`, and `checkout account admin`. The setting `E2E_PROJECTS` names a job's group, and `playwright.config.ts` keeps that group's projects. A project then waits only for the projects of its own group. One in another group runs on another stack, so it changes no catalogue this one reads.
- `speed` runs the speed budget in four parts. The setting `LHCI_PART` names a part, such as `2/4`, and `pagesOfPart` in `tests/lhci/budgets.cjs` gives it its rows: the rows go to the parts one at a time, the slowest first, each to the part with the fewest seconds so far. A row with a slowed load counts 100 seconds and any other 30, as pull request 300's check took them. Today's 17 rows come to 300, 300, 320 and 290 seconds. Each part loads and judges only its own rows.
- `check` waits for every other job. It is green only when `scope` and `quick` passed and every other job passed or the scope skipped it, and red on any other result. Its `if: ${{ always() }}` makes it run after a failure and after a cancel too. GitHub counts a skipped job as a pass, so a `check` that a cancel skipped would let the pull request merge with nothing tested; GitHub's docs on required checks advise `always()` with `needs` for this. The pull request's result keeps the name `check`, so a ruleset can require that one name however the jobs change.

The owner chose four speed parts and four browser groups, no retry of a failed browser test, and the push hook as it is: it still runs `npm run check:clean` (ADR 0013), since the repo will go private again.

Also decided:

- Each job builds the storefront itself, about a minute. A build shared through an artifact would make every test job wait for the quick job, about 2.5 minutes, first.
- A matrix job sets `fail-fast: false`. A failed shard, group or part leaves the others running, and `gh run rerun --failed` runs only it again, with `check` after it.
- Each job has a limit of its own, about twice its time: `scope` and `check` 5 minutes, `quick` 10, `backend` and `browser` 20, `speed` 25. They replace ADR 0128's 60 minutes for the one job.
- Tests tie the workflow to what it runs: `scripts/ci-jobs.test.mjs` reads the jobs, `tests/lhci/budget.test.mjs` the speed parts, and `tests/e2e/groups.test.mjs` the browser groups, through `playwright test --list`.

## Considered options

- Four groups of projects, chosen. They take about 2 to 3 minutes of tests each.
- Playwright's `--shard`. Playwright's docs say a filter such as `--shard` also runs every project the chosen tests depend on. `npx playwright test --list --project=pause` lists all 484 tests, so the shards that hold bag, admin or pause would run nearly the whole suite.
- `--project` with `--no-deps`. Playwright 1.65.2 then clears every project's dependencies, so pause could run beside bag on one stack.
- One build in the quick job, passed to the other jobs as an artifact. Every test job would start about 2.5 minutes later.
- A retry of a failed browser test on GitHub. A case that passes on its second try keeps its job green, and the flake shows only in the log.

## Consequences

- A pull request's check should take about 10 minutes. That is the slowest speed part: about 5.3 minutes of loads after about 4.5 minutes of install, build, calibration and two stack starts.
- On the public repo the check costs nothing. On a private one each job bills its own minutes, each rounded up to the whole minute, so a run would bill about 85 minutes by the public runner's times, against about 45 as one job. To go back to fewer jobs, shorten a matrix's list and its tests follow: `["1/1"]` runs the speed budget as one part, and one group that names every project runs every browser test.
- A run starts 13 jobs, at most 11 at once. GitHub Free runs 20 of an account's jobs at once, so a second pull request's check may wait for a runner. With six shards and the image check (ADR 0162) it starts 18, at most 16 at once.
- A green job reruns alone too, with `gh run rerun <run> --job <id>`, and `check` reruns after it.
- A rerun of the failed jobs keeps the scope's earlier audit. A rerun of the whole run audits again, for an advisory published since.
- Ten jobs start Postgres and Redis, so each run pulls their images ten times, and Docker Hub may answer one of them 429. That job fails, and `gh run rerun --failed` runs it again.
- Each job's log holds only its own share.
- On the owner's Mac nothing changes: `npm run test:e2e` and `npm run test:lhci` run everything when neither setting is set. `E2E_PROJECTS="bag revalidate pause" npm run test:e2e` or `LHCI_PART=2/4 npm run test:lhci` runs one job's share.
