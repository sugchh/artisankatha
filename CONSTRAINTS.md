# Constraints

The bar that every pull request meets before it merges. The owner set it on 26 November 2026, in four answers. A change that can't meet a rule says so in its pull request. Nobody edits this file to make a change pass, and a lower number needs the owner's yes and an ADR.

## Floor

- A pull request merges only after `npm run check`, `npm run test:integration`, `npm run test:e2e`, `npm run test:lhci` and `npm run test:images` passed on GitHub, or the check skipped them because the pull request changes no file they read (ADRs 0129 and 0162). Each runs as jobs of its own, and the job named `check` is green only when every one of them passed or was skipped (ADR 0142).
- A test comes before its code, and fails first. A case for code that already works goes red on a deliberately broken copy of it, then green on the real one.
- A failing test is fixed, or the code is. Nobody deletes it or skips it.
- A skipped test waits for a later slice and names it: `it.skip("slice 63: …")`. No test is marked `only`.
- No secret, key or `.env` file is committed.

## Enforced today

Each rule has a command, and a pull request fails when the command does.

| Rule                                               | Command                          | Where it runs                     |
| -------------------------------------------------- | -------------------------------- | --------------------------------- |
| Prettier 3.10.1 finds nothing to change            | `npm run format:check`           | `npm run check`                   |
| No skip without a slice, and no `only`             | `node scripts/check-skips.mjs`   | `npm run check`                   |
| No type error in the backend, Admin, shared or e2e | `turbo run typecheck`            | `npm run check`                   |
| ESLint finds no error or warning in the storefront | `turbo run lint`                 | `npm run check`                   |
| No class the theme lacks, and no colour literal    | `turbo run lint`                 | `npm run check`                   |
| Each class the lint's messages name compiles       | `turbo run test`                 | `npm run check`                   |
| Every unit test passes                             | `turbo run test`                 | `npm run check`                   |
| The storefront builds, which also checks its types | `turbo run build`                | `npm run check`                   |
| Every backend test passes on Postgres              | `npm run test:integration`       | the workflow, and the owner's Mac |
| axe finds nothing on a page at 360 or 1,280 px     | `npm run test:e2e`               | the workflow, and the owner's Mac |
| Each page a shopper meets draws, within the screen | `npm run test:e2e`               | the workflow, and the owner's Mac |
| Admin's sign-in page draws its form                | `npm run test:e2e`               | the workflow, and the owner's Mac |
| Admin's facts form saves a piece's facts at 390 px | `npm run test:e2e`               | the workflow, and the owner's Mac |
| Admin's widgets share the dashboard's packages     | `npm test` in the root           | `npm run check`                   |
| Each page keeps to its row's bytes, script, fonts  | `npm run test:lhci`              | the workflow, and the owner's Mac |
| No image on a page weighs over 120 KB              | `npm run test:lhci`              | the workflow, and the owner's Mac |
| LCP and TBT within a quarter; photo pages slowed   | `npm run test:lhci`              | the workflow, and the owner's Mac |
| Another site gets one request a page, the count's  | `npm run test:lhci`              | the workflow, and the owner's Mac |
| The images build, and the edge keeps to its rules  | `npm run test:images`            | the workflow, and the owner's Mac |
| Each job of the check ends within 25 minutes       | `timeout-minutes` of each ci job | the workflow                      |
| `check` is red unless every job passed or skipped  | the `check` job (`ci.yml`)       | the workflow                      |
| The jobs run every test once, each part balanced   | `npm test` in root, e2e and lhci | `npm run check`                   |
| A slow job runs unless the files can't reach it    | main's `scripts/ci-scope.mjs`    | the workflow, before any install  |
| The scope's places pass their tests (ADR 0129)     | `npm test` in the root           | `npm run check`                   |
| A release pull request changes only the changelog  | main's `ci-release-pr.mjs`       | the workflow, before any install  |
| shellcheck finds nothing but style in a script     | `shellcheck`, in the quick job   | the workflow, before any install  |
| actionlint finds nothing in a workflow             | `actionlint`, pinned by SHA-256  | the workflow, before any install  |
| Every shell script is on shellcheck's list         | `npm test` in the root           | `npm run check`                   |
| A commit subject has one of the six types          | `.githooks/commit-msg`           | each commit, wherever it's made   |
| No `.env` file or key-shaped line in a commit      | `.githooks/pre-commit`           | each commit, wherever it's made   |
| The hooks pass their tests, and git can run them   | `npm test` in the root           | `npm run check`                   |
| No push to `main`; no `v*` tag, pushed or deleted  | `.githooks/pre-push`             | each push, wherever it's made     |
| A release's commits came from green pull requests  | `scripts/check-release-tag.sh`   | the release's run, before a build |
| Release jobs keep their pins, secrets and rights   | `npm test` in the root           | `npm run check`                   |
| No high or critical advisory without an exception  | `node scripts/check-audit.mjs`   | the workflow, before any `npm ci` |
| No dependency's install script runs unless allowed | `strict-allow-scripts=true`      | every `npm ci` and `npm install`  |
| npm picks only versions at least 7 days old        | `min-release-age=7` in `.npmrc`  | every `npm install`               |
| Every install script in the lockfile is denied     | `npm test` in the root           | `npm run check`                   |
| The storefront names `@medusajs/types` itself      | `npm test` in the root           | `npm run check`                   |
| Every package of Medusa sits at the root           | `npm test` in the root           | `npm run check`                   |
| The storefront refuses to start without a setting  | `turbo run test`                 | `npm run check`                   |
| The backend refuses to start without a setting     | `turbo run test`                 | `npm run check`                   |
| Only development reads `.env.example`              | `turbo run test`                 | `npm run check`                   |
| No marked value in production mode, any APP_ENV    | `turbo run test`                 | `npm run check`                   |
| No secret in the check, and its token only reads   | `npm test` in the root           | `npm run check`                   |
| A test runs every function of `packages/shared`    | Vitest's `functions: 100`        | `npm run check`                   |
| `theme.css` writes the values `DESIGN.md` gives    | `turbo run test`                 | `npm run check`                   |
| Two font files, within the old font budget         | `turbo run test`                 | `npm run check`                   |

## Enforced from its lesson

The owner chose the old repo's four: security, accessibility, speed and coverage. A rule without a command is a wish. So each rule below joins the table above in the lesson that brings its tool. Accessibility joined it in lesson 31, the old speed rows in lesson 32, and coverage in lesson 34.

| What  | Rule                                                                | Tool                                       | Lesson                      |
| ----- | ------------------------------------------------------------------- | ------------------------------------------ | --------------------------- |
| Speed | For real visits on phones, LCP 2.5 s, INP 200 ms and CLS 0.1 at p75 | the visitor count (ADR 0151), read by hand | once the store has visitors |

## Which pull requests run which jobs

Every pull request runs the audit and `npm run check`. Before them, the Scope step reads its files with `main`'s copy of `scripts/ci-scope.mjs` (ADRs 0129 and 0162):

| A pull request whose every file is                                              | Skips                                                    | Image check                      |
| ------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------- |
| docs: under `docs/`, or Markdown at the root, in `.claude/` or `.github/`       | the backend's tests, the browser tests, the speed budget | skipped                          |
| in `deploy/`, or an app's Dockerfile or its ignore file                         | the backend's tests, the browser tests, the speed budget | runs                             |
| docs, browser tests outside `tests/e2e/stack/`, fakes, `scripts/` or `.claude/` | the speed budget                                         | skipped, but for the files below |
| anywhere else                                                                   | nothing                                                  | runs                             |

A mix skips only what each of its files would skip alone. The image check runs for five things in the third row's places, which it reads: the Caddy cases (`tests/e2e/caddy.spec.ts`), its own files (`tests/e2e/images/`), the sign-in to Admin (`tests/e2e/admin-api.ts`), the browser tests' `package.json`, which both apps' Dockerfiles copy, and `scripts/check-image-tree.mjs`, which the backend's Dockerfile runs.

## Measured on 28 November 2026

| What                        | Today                                                                              | Direction                   |
| --------------------------- | ---------------------------------------------------------------------------------- | --------------------------- |
| Unit tests                  | 56 shared, 493 storefront, 14 backend, 18 in the repo root                         | may not fall                |
| Backend tests on Postgres   | 37                                                                                 | may not fall                |
| Browser tests               | 7: three cases at two widths, and Admin's page                                     | may not fall                |
| Test scripts of the hooks   | 5, with 82 cases on 21 December 2026, counted as the line under this table says    | may not fall                |
| Cases that wait for a slice | 94 JavaScript cases on 22 December 2026, and no shell case, plus the 14 speed rows | back to 0 when round 4 ends |
| The check on GitHub         | 12 min 56 s with the speed budget (pull request 125)                               | stays under 20 min          |
| `npm audit`                 | 87 on 12 December 2026: 86 moderate and one high under the exception below         | may not reach high          |
| Install scripts             | 6 denied, none allowed                                                             | an ADR for each one allowed |
| Simulated LCP of the pages  | 0.76 s for text pages, 2.37 to 2.43 s for the shop and a piece (Issue 18)          | falls to the old rows       |

A case of the hooks' test scripts, the five shell scripts that `npm run test:scripts` runs, is one run of the hook or script under test whose result the case checks, such as each `takes`, `refuses` or `run_hook` line and each `git push` through the hook. A `fail` line is no case, and neither is a run in a block that waits for a slice. The 59 before were counted this way, in the four scripts there were then.

## Exceptions

An exception names its rule, its path, its reason, its owner and the day it ends.

| Rule                        | Advisory                                                  | Ends            |
| --------------------------- | --------------------------------------------------------- | --------------- |
| No high advisory stays open | dompurify, GHSA-hrxw-jjj6-2g2j (Admin's browser tab only) | 15 January 2027 |
| No high advisory stays open | domutils, GHSA-42h4-gpjh-8xhf (the emails' plain text)    | 22 January 2027 |
| No high advisory stays open | domutils, GHSA-67qx-9g9r-35qr (the emails' plain text)    | 22 January 2027 |

An exception to the audit is an entry in `audit-exceptions.json`: the advisory's id, the package and its path, the reason, the owner and the day it ends, as `YYYY-MM-DD`. From the day after it ends, the check stops again (ADR 0014).
