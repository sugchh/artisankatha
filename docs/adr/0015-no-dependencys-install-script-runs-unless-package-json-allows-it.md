---
status: accepted
---

# No dependency's install script runs unless package.json allows it

A package can name a script that npm runs on the machine that installs it: `preinstall`, `install` or `postinstall`. The script runs with the rights of whoever ran `npm ci`, before any of the store's code does. npm 11.19.1 runs such a script for every dependency and prints a warning. Dependabot now proposes new versions each week (ADR 0014), and the owner installs them on the Mac that holds the store's `.env`.

## The rule

`package.json` holds a field `allowScripts`. It names each dependency that has an install script, with `false` for denied. `.npmrc` sets `strict-allow-scripts=true`, so `npm ci` and `npm install` stop with `ESTRICTALLOWSCRIPTS` when a dependency has an install script that the field doesn't name.

On 26 November 2026 the lockfile marks six packages, and the owner chose to deny all six. None needs its script on a Mac or on GitHub's runner:

- `esbuild`, `@swc/core` and `msgpackr-extract` check for the binary that an optional dependency already installed, and fetch or build one only when it is missing.
- `@medusajs/telemetry` and `protobufjs` print a notice.
- `fsevents` is for macOS alone and ships its binary.

With the six denied, on a fresh clone of `main`: `npm ci` passes, `npm run check` passes, and the backend's 37 tests pass on Postgres.

`scripts/install-scripts.test.mjs` holds the rule in `npm test`. It reads the lockfile, where npm marks each package that has an install script, and fails when one of them isn't denied. `npm install-scripts ls` isn't the source: on some runs it lists five of the six and leaves out `fsevents`.

`scripts/check-clean.sh` runs `npm ci --loglevel=error` in place of `npm ci --silent`. A silent install that strict mode refuses exits with 1 and prints nothing.

## Allowing a script

A package that needs its script gets `true` in `allowScripts`, a line in the test that names it, and an ADR that says what the script does and why the store needs it.

## Considered options

- Approve the six and let strict mode stop only new ones, as Issue 4 first planned. Six scripts would keep running that the store doesn't need, and each new version of them would run unread.
- `ignore-scripts=true` in `.npmrc`. It also stops the root's own `prepare`, which tells git where the hooks are (ADR 0012).
- Wait for an npm that skips them by default. npm's page for `install-scripts` already describes that default, and npm 11.19.1 still runs each script with a warning. The bot's updates come each week from now on.
- The old repo turns install scripts off in one place, the backend's image (`npm ci --ignore-scripts`, its ADR 215). A developer's install and its check run them.

## Consequences

- A new dependency with an install script stops `npm ci` on the Mac and on GitHub until a commit denies or allows it by name. For a pull request from Dependabot, that commit goes on `main` or on the bot's branch.
- Dependabot itself installs with `--ignore-scripts`, which strict mode doesn't stop. So the bot can still open the pull request, and the check on that pull request stops it.
- The rule covers the moment of an install. A denied package's code still runs when the store imports it.
- `--dangerously-allow-all-scripts` runs every script whatever the field says. No command in this repo passes it.
