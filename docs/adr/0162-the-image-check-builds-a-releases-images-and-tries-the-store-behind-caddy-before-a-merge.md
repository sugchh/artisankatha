---
status: accepted
---

# The image check builds a release's images and tries the store behind Caddy before a merge

Slice 81 in round 4. No pull request's check builds an image or runs the edge (Issue 312, item 5). The check never runs `medusa build` either: only the backend's Dockerfile does. So a change that breaks an image, or a rule in the `Caddyfile`, passes the check and first shows during a release, after its version is cut. The 12 cases of `tests/e2e/caddy.spec.ts` have waited for this slice since ADR 0146.

The owner chose on 22 December 2026 what follows.

## What it does

- The **image check** builds the three images a release builds (ADR 0153) from the pull request's commit, for the chip of the machine it runs on: amd64 on GitHub, which is the server's. It pushes none of them.
- It then starts the store from the backend's and the storefront's images, behind Caddy with the production `Caddyfile`: the databases, the migrate one-shot, the demo store's seed, then everything else. The deploy image is only built, since no container of it ever starts.
- Last it runs `caddy.spec.ts` against that store.
- One command, `npm run test:images`, does all of it, on GitHub and on the owner's Mac. On GitHub it is the job `images`, which `check` waits for, so a broken image blocks the merge.

## When it runs

- On every pull request that changes a file an image or the edge could be made from. It skips a pull request only when every file it changes is in a safe place: docs, browser tests outside `tests/e2e/stack/`, fakes, `scripts/` or `.claude/`. These are the places that skip the speed budget (ADR 0129).
- Four things in those places start it all the same: `caddy.spec.ts`, the image check's own files, the browser tests' `package.json`, which both apps' Dockerfiles copy, and `scripts/check-image-tree.mjs`, which the backend's image runs as it is built.
- Everything in `deploy/` and both apps' Dockerfiles start it. They still skip the backend's tests, the browser tests and the speed budget, which read none of them.
- `scripts/ci-scope.mjs` says so in a third output, `images`. As with the other two, the job runs unless the output says `false`.
- It stays so when the repository goes private. ADR 0146 and Issue 312 had it for Docker's files alone, to save Actions minutes. Of the 13 pull requests looked at on 22 December 2026, that rule would have run it on 6 and this one on 10. The four between them changed the lockfile, the shared package or an app, and any of those can break an image.

## Production mode, with no fakes

- The containers run as the images are made: `NODE_ENV=production`, with `APP_ENV=test`, as on the Mac (ADR 0146). In production mode the backend refuses the tests' fakes, their marked secrets and Cloudflare's test secret (ADRs 0023 and 0118), and that rule stays whole. So this store has no fake.
- No test reaches an outside service (ADR 0118), so the containers sit on a network with no way out. Caddy alone is also on a second network, since a port can't be published from a closed one.
- Every secret is made for the run and kept in no file of the repository. Shiprocket's three values are made up too, since the courier's webhook needs its token and the backend takes all three or none. Razorpay, SES, Google, R2 and Sentry are unset, as `APP_ENV=test` allows.
- With no way out, the delivery check can't ask the courier, and a piece's page answers "We deliver to 700029." with no date. The case that reads it is about which address is counted, and that happens before the courier is asked (ADR 0091).

## How it is put together

- `deploy/compose.images.yml` is layered on `deploy/compose.prod.yml`, as the Mac's file is, so a mistake in the production file fails the image check too. It holds what differs: the project `artisankatha-images`, the images built here, `APP_ENV=test`, the hosts `storefront.localhost`, `www.localhost`, `api.localhost` and `admin.localhost` on port 8080, the closed network, Docker's `local` log driver, and the seed.
- The storefront's image is built for those hosts, with Cloudflare's test site key and no visitor count's token.
- The cases have a Playwright config of their own, since the browser tests' config starts the stack that runs without Docker (ADR 0024).
- The command stops with a message when port 8080 is taken, and never stops a container it didn't start. It holds port 18080 on 127.0.0.1 until it ends, and stops when that one is taken, so two runs never share the project. When it ends, passed or failed, it removes its containers, volumes, networks and images. Docker's build cache stays, so the next run builds faster.
- When it fails, it prints the containers' logs first. They hold no secret that outlives the run.

## Tests

- The 12 waiting cases come on, 47 tests when they run. Three things in them described the old store or its setup, and the owner approved changing these and no others:
  - The policy loses `upgrade-insecure-requests`, which this store sends only for an https site (ADR 0105).
  - The backend's log line for a refused courier event may go on after the AWB, since this store adds the courier's status and the cause. The webhook's token is the run's own.
  - The forged-address case expects "We deliver to 700029." and reads Redis inside its container, since production's Redis publishes no port and has a password.
- The case ADR 0146 promised is new. It stops the storefront, opens an order link, gets 502, and finds neither the link's token nor its query in any line Caddy wrote.
- `deploy/compose.test.mjs` reads the new layer as it reads the other two, with a case for the closed network. `scripts/ci-scope.test.mjs` and `scripts/ci-jobs.test.mjs` cover the output and the job.

## Tried first

All of this ran on the owner's Mac on 22 December 2026, from commit `82189b6`:

- The 47 tests and the new one passed, with the changes above. 38 of the 47 passed with none: the changes are for the policy's 7, the log's one and the forged address's one.
- From nothing to the last test took 70 seconds once the images were there: 25 for the databases and the migrations, 19 for the seed, 18 for the start and 8 for the tests.
- The backend had no way out: a request to an outside address failed at the name.
- The first build took 6 min 38 s, much of it downloading packages. On GitHub the three images took 3 minutes in v0.3.0's release.

## Considered options

- Docker's files alone, or every pull request. The first misses the lockfile, the shared package and `medusa build`. The second spends 6 minutes on a change to an ADR.
- The backend in test mode with the fakes, close to the old store's stack. The PIN case would keep its words, and the whole browser suite could run on the images. It isn't the mode a shopper gets, and Medusa's session cookies differ in it.
- Production mode with the fakes let in by a new setting. A setting that lets a fake decide an order is paid must not exist in the image that production runs.
- A Compose file of its own, as the old store had. It would drift from the production file, which is the one that has to work.
- Production's own public values in the storefront's image. Its pages would then point at `artisankatha.com`, which no container here can reach.

## Consequences

- A pull request that changes only `deploy/` waits about 6 minutes, by estimate, in place of about 4. Most others wait no longer, since the slowest browser and speed jobs already take 6 to 7.
- The repository is public, so the job costs nothing today. On a private one it bills about 7 minutes a run, by the same estimate, beside about 85 for the rest (ADR 0142).
- A wrong value in `deploy/build/production.env` still passes, since the image check builds with values of its own. So does a fault that only production's real services or Cloudflare would show: `deploy/live.mjs` reads the live store after each deploy.
- The release builds its images again, from `main`. Nothing it does changes.
- Port 8080 is the Mac's own store's too, so the two can't run at once.
- What no longer holds:
  - ADR 0129: a pull request that changes only `deploy/` or a Dockerfile runs the quick job alone, as ADR 0146 amended it.
  - ADR 0146: the CI stack, which is now the image check, and its limit to Docker's files.
- `CONSTRAINTS.md` gains the image check's row, its command in the Floor and its column in the table of what runs when, and its count of waiting cases falls from 114 to 102.
- Issue 312's item 5 is answered. Its item 12 is answered in part: the backend's image must now start with the compiled shared package before a merge.
- No package and no action is added.
