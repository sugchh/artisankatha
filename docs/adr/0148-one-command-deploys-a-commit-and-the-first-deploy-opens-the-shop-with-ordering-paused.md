---
status: accepted
---

# One command deploys a commit, and the first deploy opens the shop with ordering paused

Slice 87 and the first half of slice 92 in round 4, brought forward for the launch: lesson 133. The images and their Compose project exist (ADR 0146), and so does the server behind its Tunnel (ADR 0147). What was missing is the way from a commit on `main` to the store that a visitor opens. The old store had a runbook line of eight commands for it, and later a release workflow that ran the same line (its ADRs 0125 and 0128). Until this store has its own workflow (slices 83 and 91), each change is deployed from the developer's Mac, so the way has to be short and hard to get wrong.

## One command, in four parts

- `bash deploy/deploy.sh`, on the Mac, builds the commit's two images and pushes them, copies the project's files to the server, switches the server to the commit and reads the live store from outside. It takes only GitHub's newest `main`, from a folder where `git status` is empty, since Docker builds from the files in the folder: an untracked file would be in the image and in no commit (Issue 312, item 6).
- `deploy/switch.sh`, on the server, switches it to one commit: settings, images, a check of Caddy's rules, migrations, containers. Each part runs only when the one before it worked, so nothing has changed for a visitor until the containers do. If a new one isn't healthy, the command that goes back is the last line. The `.env` takes the new commit's name after everything else, so until then a restart of the server brings the old one back.
- The server keeps each commit's `compose.prod.yml` and `Caddyfile`, and the images of the last two weeks. `sudo bash /srv/artisankatha/production/switch.sh <sha>` brings a commit back with all four, and asks no registry for what is there. A migration is not undone, so a migration only ever adds what the commit before can live with. The migrations make a new module link's table and never delete one (`--execute-safe-links`): with no terminal to ask, Medusa would stop on a link the older commit doesn't have.
- Caddy starts afresh at each deploy, a second after the shop, where the old store reloaded it. Its healthcheck asks for the shop, so a Caddy that was up while the shop was away counts as unhealthy for up to half a minute after, and Compose would call the deploy failed.
- `deploy/live.mjs`, on the Mac, is the deploy's test. It asks the four hostnames what a visitor and a stranger would ask, and fails on a closed shop, an open route, a missing header, a page Cloudflare has changed, or a web port of the server's own. It was written before the first deploy, and failed eleven of its fifteen rules.
- `deploy.sh` stops if GitHub's registry would hand either image to a stranger: the storefront's holds keys that `next build` wrote into it (ADR 0146).
- Every part is safe to run again. The first deploy stops once by design, for the warehouse, and the way on is the same command.

## The settings

- The server's `.env` holds every secret of the store, readable by `deploy` alone. `deploy/settings.sh` is the one program that writes it. It makes the store's own secrets on the server, so they are in no other place, and asks for the ones an outside service gave, its secrets hidden as they are pasted. It refuses a value that doesn't have its service's form, which catches an access key pasted where its secret goes.
- `switch.sh` runs it before each deploy, so a setting that a later commit needs is asked for at that deploy. Its table names how the server gets each setting, and a test holds the table to `.env.example`.
- The addresses and names that aren't secret (the bucket, the photographs' address, the sender's address, the region) are in that table, so a change to one is a reviewed commit, and each deploy puts it back. The storefront image's public values are in `deploy/build/production.env` for the same reason.
- Compose reads a `$` in a value as a variable, so `settings.sh` writes every value in single quotes.

## The first deploy

- The store runs as `APP_ENV=production` from the first start. Production refuses Razorpay's test keys: with them, anyone could "pay" with a published test card. Live keys come when ordering opens, so until then the store has none, offers cash on delivery, and has ordering paused.
- setup-store writes the pause in production (ADR 0126), and it refuses to run before the operator has entered the warehouse in Admin. So the first deploy opens Admin alone: the backend and Caddy, while the shop answers 502. Once the warehouse is there, the same command sets the store up, paused, and starts the storefront. No visitor can ever reach a shop that takes orders before the operator opens it.
- `switch.sh` runs setup-store only while the store has no publishable key. Later it is run by hand, when a setting changes what it would make, such as Razorpay's keys.
- The shop opens empty. The owner chose on 19 December 2026 to add every piece in Admin from scratch, so nothing moves from the old store.
- The photographs go to the old store's R2 bucket, under a folder of their own, `pieces`, with a token of their own. Its address, `media.artisankatha.com`, is on the store's zone, so Cloudflare resizes every photograph and the store's own resizer is off (ADR 0115).

## What starts the store

- systemd does, through `artisankatha-production.service`. Docker alone would bring back the five containers at once after a restart of the server, before Postgres answers. The service runs `docker compose up --wait`, which starts them in order, and `docker compose stop` before Docker stops. It never migrates.
- `check.sh` has three more rules: the settings are `deploy`'s alone, the service starts with the server, and the five containers are healthy.

## Not here yet

- No dump is taken before a migration, and no backup beyond the host's weekly one, until lesson 134.
- The Mac builds the images: a few minutes when only the code changed, and about fifteen from nothing. Building them in a workflow would take minutes of the private repository's quota (Issue 312, item 4).
- The server pulls images by tag, which a push could move, and not by digest (Issue 312, item 4).
