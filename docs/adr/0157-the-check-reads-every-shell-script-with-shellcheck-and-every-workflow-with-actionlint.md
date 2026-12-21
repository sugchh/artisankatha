---
status: accepted
---

# The check reads every shell script with shellcheck, and every workflow with actionlint

The owner approved both tools on 21 December 2026, in the retro of spec 325. The repo runs 23 shell scripts: the deploy, the backup, the server's setup and check, `release`'s forced command, the hooks, the hooks' tests and the browser tests' stacks. It runs two workflows. Until now only their tests and `bash -n` read them.

## Where they run

- Two steps of the check's quick job, after the release pull request's rule and before `npm ci`: Shellcheck, then Actionlint. Every pull request runs them. The scope decides only the slow jobs (ADR 0129), and both steps take seconds.
- Neither is in `npm run check`, so a machine without them still runs the check. A machine that has them runs the steps' commands from the repo's root: `brew install shellcheck actionlint` on a Mac.

## shellcheck

- It's the one GitHub's Ubuntu image holds, so the check downloads nothing for it. `ubuntu-latest` has been Ubuntu 26.04 since November 2026, with shellcheck 0.11.0, by GitHub's runner-images list (Ubuntu 24.04's is 0.9.0). The step prints the version.
- It reads the files on its list, which names them by folder. `scripts/ci-lint.test.mjs` finds every shell script in the repo, by its `.sh` or a `#!` line that runs a shell, outside the folders `.gitignore` names. The test fails when the list misses one, or names a file that isn't one.
- `SHELLCHECK_OPTS=--severity=info` reports every finding but style. Style's findings are opinions. Info's hold SC2086, the unquoted variable, the commonest real bug in a script.
- What it found at that level when it came:
  - 3 warnings, SC2155: an `export` of a command's output hides the command's failure from `set -e`. Fixed in `tests/e2e/stack`.
  - 4 notes, SC2015, on the scripts' way to stop, `A && B || refuse`. That `refuse` runs when `B` fails is what is meant, so each line has a directive that says so.

## actionlint

- Its release, 1.7.12, from the release page on GitHub, fetched with `curl`. The step checks the file with `shasum -a 256` against the SHA-256 that the release's `actionlint_1.7.12_checksums.txt` gives, and runs nothing when they differ. The check adds no action (ADR 0153's test holds the release to the check's two).
- It hands each step's `run:` script to the image's shellcheck, with the same `SHELLCHECK_OPTS`. It found one note, SC2016, in `release.yml`'s credential helper, whose single quotes are meant: the helper's own shell reads the token. That line has a directive too.
- A new version is a pull request that changes the version and the SHA-256 together, from the new release's checksums file. Dependabot doesn't see it.
- `shasum`, not `sha256sum`: the test runs the step on a Mac too, which has only `shasum`.

## Tests

- `scripts/ci-lint.test.mjs`: shellcheck's list holds every shell script and nothing else, each pattern expanded by bash as the runner expands it. The Actionlint step runs in a folder of its own with a `curl` that hands back a made-up release. It refuses one whose SHA-256 isn't the pinned one, runs one whose SHA-256 is, and passes the shellcheck settings of the Shellcheck step.
- Each case failed first on a broken copy of the step: the list without `tests/lhci`, the step without its `shasum`, and actionlint without `SHELLCHECK_OPTS`.

## Considered options

- An action for either tool. Rejected: the check adds no action, and each would be somebody else's code with the job's token.
- A job of its own that the scope skips when no script or workflow changes. Rejected: a runner of its own takes longer to start than both steps take. The scope job runs main's copy of `ci-scope.mjs`, so a new output would work only once main had it.
- shellcheck from its release, pinned as actionlint is. Rejected for now: the image has it. The cost is below.
- Every finding, style too. Rejected: it needs directives for opinions, such as SC2001's `${//}` in place of a `sed` that prefixes each line.

## Consequences

- A pull request that adds a shell script adds it to shellcheck's list in `ci.yml`, or the root tests fail.
- A new image can bring a newer shellcheck with new findings, and turn the quick job red on a pull request that changed no script. The log names the version. Fix the finding, or pin shellcheck as actionlint is.
- Each run downloads actionlint's release, about 2 MB, from GitHub. When that fails, the quick job fails, and a re-run tries again.
- `turbo.json` adds every `.sh` file and `.gitignore` to the root tests' inputs, so a new script reruns them.
- No package is added.
