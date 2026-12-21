---
status: accepted
---

# Merging a release pull request releases the store, and GitHub deploys it

Slices 83 and 91 in round 4, brought forward for the launch. Until now a release and a deploy were each done on the owner's Mac. ADR 0106 makes the tag there and pushes it, and a GitHub release is made by hand. ADR 0148's `bash deploy/deploy.sh` builds both images, pushes them, and switches the server over `ssh -t` as `ops`, who types the password `sudo` asks for. A deploy took `main`'s newest commit, whether or not a release named it. The old store built and deployed on GitHub from a tag pushed on the Mac, after an hour's preflight on the Mac (its ADRs 0128, 0309, 0314, 0316 and 0341). The owner chose on 21 December 2026 that releases come from GitHub, in three rounds of questions, and the same day settled what planning the work had left open. Both sets of answers follow. Issue 325 holds the spec.

## Only a release deploys

- A release is a version with a tag (`CONTEXT.md`). GitHub builds its images and deploys it. A merge to `main` that cuts no version deploys nothing. The old store began with every merge deploying (its ADR 0128) and moved to tags (its ADR 0309).
- Every deploy restarts the backend. Releases gather merges into fewer restarts, at times the owner picks by when they merge, and build images fewer times out of the 2,000 minutes a month a private repository gets.

## What starts a release

- Merging the release pull request on GitHub. `.github/workflows/release.yml` runs on each push to `main` and asks two things: whether `CHANGELOG.md`'s newest version has no tag, and whether the pushed commit is the one that adds that version, which its first parent's `CHANGELOG.md` then lacks. Most pushes end there.
- When both hold, the run goes in this order: the tag check below; the three images built and pushed; the annotated tag pushed, with `node scripts/changelog.mjs notes` as its message; the GitHub release (`gh release create --notes-from-tag`, a pre-release while the version is below 1.0.0, as ADR 0106 has it); the deploy; then `deploy/live.mjs` from outside. The tag goes up only after the images are pushed, so a build that fails uses up no version, as v1.0.0 and v1.0.1 were used up in the old store (its ADR 0314).
- A release that fails before its tag is retried from its own run, with "Re-run failed jobs". A later push to `main` never releases that version: it would carry a change that the version's notes don't list. Its run ends with a notice that says to run the release's own run again.
- The run is on `main`, so its build can reuse the layers the release before it pushed. The old store's runs were on tags, and none could read another release's layers (its ADR 0316).
- Releases wait for each other, and the button that deploys a release (below) waits in the same line. No run cancels one in progress. GitHub keeps a single run waiting in the line and drops an older one that waits, so a release dropped that way is run again by hand.
- A release pull request holds the cut and nothing else. The check's quick job refuses a pull request that adds a version to `CHANGELOG.md` and changes any other file, so a feature can't deploy by a stray cut. A fix that must go out quickly is two pull requests: the fix, then its release.
- The release pull request is opened as today: `node scripts/changelog.mjs cut` on a branch, and the owner commits, pushes and merges it. A button that opened it would need a personal token in GitHub's secrets, since a pull request opened with the workflow's own token starts no check.

## The tag check

- The workflow makes the annotated tag in its runner and runs `scripts/check-release-tag.sh` on it before anything is built: annotated, named `vMAJOR.MINOR.PATCH`, its changelog in form with the version's section, on a commit that `main` on GitHub contains.
- Its last condition is new, in the place of the old store's `release-preflight` status: every pull request merged since the release before passed `check` on GitHub, and every commit on `main` since then came from one. It reads GitHub and spends no minutes, and it stands in for the ruleset "main merges only on a green check", which GitHub Free drops once the repository is private (ADR 0152).
- A refusal on GitHub's runner is an `::error::` line on the run's page.
- The release runs no test of its own. The old store's release ran the slow tests, used 2,540 of its 2,000 minutes in October, and failed 14 of 23 runs; its answer was an hour's preflight on the Mac (its ADR 0316). Here each pull request's check is the test.
- `.githooks/pre-push` refuses every `v*` tag that the Mac pushes or deletes, and says that merging the release pull request makes it. A tag pushed by hand would be a version that never deploys. The hook still refuses `main`, `master` and `develop` (ADR 0152).

## How GitHub reaches the server

- A user of its own, `release`, logs in with a key that only the workflow holds. The key, the server's address and its host key are the repository's secrets, and SSH checks the host key (`StrictHostKeyChecking yes`). `AllowUsers` lets in `ops` and `release`.
- `release` never gets a session. Its line in `authorized_keys` is `restrict` and a forced command, a program that takes a commit's SHA and the digests of its three images and nothing else, and runs as root through `sudo` for that program alone, with no password. sshd runs a forced command through the user's own shell, so `release` has `/bin/sh`: with `nologin`, every deploy would be refused.
- `sudo` clears the environment, and what SSH was given with it. So the program checks the four words as `release`, then runs itself under `sudo` with them as arguments. As root it checks them again and reads nothing from the environment, and the `sudo` rule stays one line.
- As root, the program starts `switch.sh` as a service of its own (`systemd-run`), whose lines go to the server's journal, and GitHub's run only follows them: a switch that wrote to the connection died at its next line when the run was cancelled, timed out or lost its network, maybe halfway, with nothing gone back. `switch.sh` lets one switch run at a time, a deploy's or the operator's by hand, and one that comes while another runs waits for it, 15 minutes at most. So ssh's 255 means that it never reached the server or that its connection dropped while the switch may still run, and a run tried again waits for that switch.
- `setup.sh` installs the program, as `ops`, and never a deploy, so the key can't run a program that a later commit changed. It takes `release`'s public key as `setup.sh --release <file>.pub`, and a later run without one keeps the key the server has. It tests the `sudo` rule (`visudo -cf`) before it installs it: a broken one stops every `sudo`, `ops`'s too, and root can't log in over SSH.
- The server fetches everything else itself, with the token `deploy` already has, which may only read packages (ADR 0147): the backend's image, the storefront's, and a third, `ghcr.io/sugchh/artisankatha-deploy`, built from scratch with the commit's `compose.prod.yml`, `Caddyfile`, `settings.sh`, `switch.sh` and `backup/`. Nothing is copied to the server over SSH.
- So the key alone can switch the store only to a commit whose images are in the registry, an older one included. Writing to the registry is as good as root on the server, as the Mac's token is today, so the job that holds the key runs no action and pushes nothing.
- Port 22 stays open to every address, as now: GitHub's runners have no fixed addresses.

## The settings

- The release never asks for anything. `settings.sh` still makes the store's own secrets on the server, and in a terminal it asks as before. With no terminal, `switch.sh` first runs `settings.sh --lacking`, which names every outside setting the commit needs and the server lacks, and writes nothing. The deploy then stops before the store's two images are pulled. The deploy image is there by then, since it brings the commit's own `settings.sh`. The owner sets each one over SSH, `settings.sh <NAME>` as `deploy` (`deploy/README.md`), then deploys the release again with the button.
- No store secret goes into GitHub. GitHub holds the key, the server's address and its host key.
- With no terminal, the end of a failed step's log goes to the server's journal, and the run prints the command that shows it. A run's log on GitHub is public while the repository is, and a database's error can hold its address and password.

## The images

- GitHub builds amd64 alone, the server's chip. On the Mac, `compose.mac.yml` builds its own backend image, `artisankatha-backend:mac-<sha>`, as it builds the storefront's, and never pushes it. In a private repository, GitHub's arm64 runners count against the minutes, and arm64 under emulation would take most of them (Issue 312, item 5).
- Each image is built from a fresh checkout of the commit (Issue 312, item 6) and tagged with the commit's SHA and the release's version. The server pulls each by the digest that the release pushed, and refuses an image whose digest differs (Issue 312, item 4). Each image is one manifest, built with no provenance and no SBOM, so it has one digest to compare. GitHub's build attestations would prove the same, and need GitHub Enterprise Cloud for a private repository.
- A job of its own, with `packages: write` alone and no secret, keeps each package's newest 30 releases, as the old store's did. It deletes only versions with a `v*` tag: the images `deploy.sh` pushed have none, and the server runs one of them until the first release.
- The run stops before the tag if a stranger can pull any of the three packages, as `deploy.sh` stopped before the server: the storefront's holds keys that `next build` wrote into it (ADR 0146).
- No action is added. The jobs use the pinned `actions/checkout` and `actions/setup-node` that the check already uses, and run `docker buildx`, `ssh` and `gh` themselves. The job that holds the key runs no action at all, and `live.mjs` runs in a job after it, without the key.

## Going back

- `release.yml` has a button (`workflow_dispatch`) that deploys a release by its tag, through the same forced command, and pulls whatever the server no longer has. It takes a tag and never a bare commit, so only a release reaches the server. The same button goes forward again, and finishes a release whose deploy stopped for a setting. It reads the release's digests from the registry by its tag. The owner accepted that whoever can write to the registry could change them.
- When a container isn't healthy after a switch, `switch.sh` switches back to the commit before by itself, and the run fails and says so. A migration only ever adds what the commit before can live with (ADR 0148), so that commit runs on the newer database. On a first deploy there is no commit before, and `switch.sh` stops and says so.
- When `live.mjs` fails after a healthy switch, the run fails and GitHub emails the owner, and nothing goes back: the cause may be Cloudflare's and not the commit's. The owner decides, with the button.
- Going back by hand needs nothing from GitHub: `ssh -t artisankatha sudo bash /srv/artisankatha/production/switch.sh <sha>`, as `ops`, with what the server holds. `switch.sh` keeps each commit's digests beside its `compose.prod.yml` and `Caddyfile`, and reads them back here. The commits `deploy.sh` put on the server have none, and run by their tag.
- `switch.sh` takes a whole backup before a commit that is new to the server, in the place of one that came from the Mac (ADR 0149). New means that the commit has never run healthy there, not that its files are missing: a deploy that stopped after its files arrived still backs up when it is tried again. Going back to a commit that ran takes no backup, so a broken store can always go back.
- An urgent fix may go out without that backup while the backups are broken. Only the operator can deploy it so, on the server, by hand, for a commit whose files the server has: `sudo bash /srv/artisankatha/production/switch.sh <sha> no-backup`. GitHub can't, since the forced command passes `switch.sh` only a SHA and two digests. A failed backup's refusal prints that command. Without `no-backup`, a commit new to the server always gets its backup.

## The Mac

- `deploy/deploy.sh` is deleted, so there is one way to the server. The Mac builds and pushes no image, and the owner revokes the token that may write packages. `node deploy/live.mjs` still runs on the Mac.
- A new server is set up with `setup.sh` as before, then the button, which stops before anything changes and names every setting the server lacks, then `settings.sh` as `deploy` in a terminal, then the button again. `settings.sh` reaches a new server only with its first deploy. The first deploy still opens Admin alone until the warehouse is entered (ADR 0148), and the button again opens the shop.

## A release restarts the store

- Every release restarts the backend, and the store fails for as long as the new one takes to start. The tag's message, and so its GitHub release, ends with a line that says so.
- Running the old and the new backend side by side while Caddy moves between them waits for Medusa's Redis modules (Issue 312, item 10). Until then the event bus, the workflows' state and the locks live in the process, and `reconcile-payment-attempts` would run in both, which could refund a payment twice.
- Caddy holding a visitor's request while the backend starts, which the plan for slice 91 had, waits too, for an ADR of its own: a shopper would see the difference.

## When it lands

- Before ordering opens, and before the repository goes private.
- The first two releases from GitHub are its rehearsal, while ordering is paused: the build, the tag check, the stop for a missing setting (with one outside setting taken out of the server's `.env` by hand first, then put back with `settings.sh`), the button back to the first release and forward to the second, and `live.mjs` at the end of each.
- The automatic going back is proven by `deploy/deploy.test.mjs` against a stub Docker, since proving it on the server would need a broken commit on `main`.

## Tests

- `deploy/deploy.test.mjs`: `switch.sh` switches back by itself when a container isn't healthy, refuses an image whose digest differs, and backs up a commit new to the server, again after a stop; with no terminal, every outside setting the server lacks is named, nothing is written, and no line of a failed step's log is printed; the forced command refuses anything but a SHA and three digests.
- A test of `release.yml`, beside `scripts/ci-jobs.test.mjs` and `scripts/ci-secrets.test.mjs`: every action pinned to a commit, and none the check doesn't already use; the job that holds the key runs no action, reads the three secrets and pushes nothing; only the job that builds the images and the job that keeps 30 releases may write packages; the tag is pushed after the images; no run cancels one in progress; `ci.yml` reads no secret.
- `deploy/host.test.mjs`: `release`'s files in `etc`, its forced command and its one line of `sudo`, and still no address or key in the folder. `check.sh` gains a rule for each.
- `deploy/compose.test.mjs`: the production file pulls each of the store's images by digest; the Mac's layer builds the backend and pushes neither image.
- `scripts/check-release-tag.test.sh`: the four cases waiting for slice 83 come on, the three for the old preflight rewritten for the pull requests' checks.
- `scripts/pre-push.test.sh`: the cases for a `v*` tag, the two waiting for slice 83 among them, expect a refusal. `CONSTRAINTS.md`'s count of the hooks' cases may not fall, and its six shell cases waiting for slice 83 go to none.
- `scripts/ci-scope.test.mjs` or the quick job's own test: a pull request that adds a version and changes another file is refused.

## Considered options

- Every merge deploys, as the old store began (its ADR 0128). Rejected: a restart for each merge, and an image build for each out of a private repository's minutes.
- The tag pushed from the Mac, as the old store did. Rejected: it keeps a step on the Mac.
- A button that releases after the release pull request merges. Rejected: two steps where one does, and merging already picks the time.
- The old store's key for `deploy`, which copies files and runs commands. Rejected: `deploy` is in the `docker` group, so the key alone is as good as root.
- SSH through the Tunnel with a Cloudflare Access service token, or Tailscale, with port 22 closed. Rejected for now: one more login for the owner's own SSH, or one more account. The old store rejected the first too (its ADR 0036).
- The server pulls, with a timer that watches for a release. Rejected: the run on GitHub can't see the deploy, and the server would need a token that reads the private repository.
- The store's outside secrets in GitHub's secrets, pushed at each deploy. Rejected: ADR 0148 keeps every secret on the server alone.
- arm64 built on GitHub too. Rejected for the minutes.
- The whole check run again on the release commit, about 80 minutes each time, or the old store's preflight on the Mac (its ADR 0316). Rejected: the minutes, and the Mac.
- `deploy.sh` kept as a second way to deploy. Rejected: two ways to the server, and a token on the Mac that writes packages.
- Going back by running an old run's deploy job again. Rejected: GitHub allows that for 30 days only.
- No two backends side by side yet. Taken: it waits for Issue 312, item 10.
- A "Cut a release" button. Rejected: a personal token that expires, in GitHub's secrets.
- Any push to `main` releases a version that has no tag. Rejected: after a build that failed, the next merge would go out under a version whose notes don't list it.
- A second `sudo` line that keeps what SSH was given (`env_keep`). Rejected: a program running as root would read its orders from the environment.
- `release`'s public key kept in `deploy/host`. Rejected: no file there holds a key (ADR 0147), and `ops`'s key reaches the server the same way.

## Consequences

- A release is four steps for the owner, none of them a build: cut on a branch, commit, push, merge. A deploy that stops for a setting adds `settings.sh` over SSH and the button.
- Each release costs Actions minutes for three builds, about 16 minutes from nothing in the old store, less with the layers of the release before. Each other push to `main` costs a minute for the question whether it releases.
- GitHub holds a key that can switch the store to any commit in the registry, and the server's address, which no file held before (ADR 0147).
- What no longer holds:
  - ADR 0106: the tag made and pushed on the Mac, the GitHub release made by hand, and the pre-push hook running the tag check.
  - ADR 0146: the backend's image built for both chips and pushed by the developer, and `compose.prod.yml` and the `Caddyfile` reaching the server from the developer's Mac.
  - ADR 0147: `AllowUsers` naming `ops` alone, and the server's address in no place but the Mac's `~/.ssh/config`.
  - ADR 0148: `deploy.sh` and the Mac building the images, and `settings.sh` asking at the deploy.
  - ADR 0149: the backup before each commit that comes from the Mac. It comes before each commit new to the server.
  - ADR 0152: the hook running the tag check for each `v*` tag.
- `CONTEXT.md`'s Release, Deploy and Server say so. `CONSTRAINTS.md`'s row for the pre-push hook adds "no `v*` tag".
- Issue 312's items 4 and 6 are answered here, item 5 in part: the release builds the images, and a pull request's check still doesn't (slice 81).
- No package is added.
