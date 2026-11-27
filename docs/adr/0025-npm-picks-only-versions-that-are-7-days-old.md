---
status: accepted
---

# npm picks only versions that are 7 days old

Dependabot proposes a release once it is 7 days old (ADR 0014). Lesson 27 typed `--min-release-age=7` by hand for the same reason (ADR 0017): other people have a week to find a broken or hijacked release, and the registry to pull it. From lesson 31 `.npmrc` says `min-release-age=7`, so every `npm install` in the repo follows the rule without the flag. The owner chose this on 27 November 2026.

With the setting, npm builds the tree from versions published more than 7 days ago, and stops with an error when no version fits.

## Considered options

- Keep typing the flag. Every lesson's install command would carry it, and an install without it would take whatever is newest.
- No age at all, and trust the audit. The audit knows only the advisories that someone has filed already (ADR 0014).

## Consequences

Tried on 27 November 2026 with npm 11.19.1:

- `npm ci` installs the lockfile's versions as they are, even one that is 3 days old. So does `npm install` with no package named. Dependabot's pull requests change the lockfile, and the check installs them with `npm ci`.
- `npm install <name>` takes the newest version that is 7 days old: `@axe-core/playwright` 4.14.0, not 4.14.1, which was 3 days old.
- `npm install <name>@<version>` of a younger version stops with `notarget`. A security fix that can't wait goes in with `--min-release-age=0` on that one command.

Read in dependabot-core's code, not tried: its npm updater reads this line too (pull request 15132). For a version update the 7 days become the least of each cooldown, and `dependabot.yml` asks for 7 already. A security update runs npm with `--min-release-age=0` (pull request 15139), so a fix doesn't wait (ADR 0014).
