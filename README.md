# ArtisanKatha

The store for handmade pieces from Bengal, built again from an empty folder.

## Run the check

```sh
npm ci
npm run check
```

On GitHub the check runs as jobs at the same time (ADR 0142): `npm run check`, the backend's tests in two shards, the browser tests in four groups, the speed budget in four parts and the image check. To run one job's share on your Mac, name it as the workflow does: `E2E_PROJECTS="bag revalidate pause" npm run test:e2e`, or `LHCI_PART=2/4 npm run test:lhci`.

`npm run test:images` is the image check (ADR 0162). It builds the three images a release builds, starts the store from them behind Caddy, and tries the edge's rules on it. On GitHub it runs when a pull request changes a file that an image or the edge could be made from. On your Mac it needs Docker and port 8080, so stop the store in containers first. It removes all it made but Docker's build cache.

## Run the services

Postgres and Redis run in Docker, and only this machine can reach them.

```sh
docker compose up --wait
docker compose down
```

## Run the backend

The backend is a Medusa application in `apps/backend`. It reads its settings from `apps/backend/.env`, which git never sees.

```sh
cd apps/backend
cp -n .env.example .env
npx medusa db:migrate
npx medusa exec ./src/scripts/setup-store.ts
npm run dev
```

`setup-store` makes the store from the business record and prints the storefront's publishable key. Run it again at any time: it writes only what is missing. `npx medusa exec ./src/scripts/setup-store.ts -- --check` writes nothing, names what a run would make, and exits 1 while anything is missing.

Admin is at http://localhost:9000/app. `npm run test:integration` runs the backend's tests on Postgres.

## Run the storefront

The storefront is a Next.js application in `apps/storefront`. Its server reads the backend's address and the publishable key from `apps/storefront/.env.local`, which git never sees.

```sh
cd apps/storefront
cp -n .env.example .env.local
npm run dev
```

Put the key that `setup-store.ts` prints into `.env.local` first, and start the backend. The store is at http://localhost:3000.

## Run the store in containers

The store runs on a server as two images, the backend's and the storefront's, beside Postgres, Redis and Caddy in one Compose project (`deploy/compose.prod.yml`, ADR 0146). On your Mac, `deploy/compose.mac.yml` layers what differs on top of it, and the store answers on http://localhost:8080 with Admin on http://admin.localhost:8080/app. Copy `deploy/.env.example` to `deploy/.env` and fill it in first; git never sees it. From the repo's root:

```sh
export IMAGE_TAG=$(git rev-parse HEAD)
docker compose -f deploy/compose.prod.yml -f deploy/compose.mac.yml run --rm migrate
docker compose -f deploy/compose.prod.yml -f deploy/compose.mac.yml run --rm seed
docker compose -f deploy/compose.prod.yml -f deploy/compose.mac.yml up -d --wait
```

Your Mac builds both images of the commit: the first command builds the backend's, as `artisankatha-backend:mac-<sha>`, and the first `up` the storefront's, with your public values. It pulls and pushes neither, since production's images come from a release (ADR 0153). The seed prints the publishable key: put it into `deploy/.env` before `up`. `down` stops the stack and keeps its data; `down -v` deletes it too.

## Release the store

Merging a release pull request releases the store, and GitHub then builds its images and deploys it to https://artisankatha.com (ADR 0153). A merge that cuts no version deploys nothing. A button on GitHub deploys any release by its tag, to go back or forward again, and `node deploy/live.mjs` reads the live store from outside at any time. [deploy/README.md](deploy/README.md) has how to release, the button, going back without GitHub, changing a setting, the first deploy, the backups, and what each failure means.

## Set up the server

The store's server is one Ubuntu 26.04 machine behind a Cloudflare Tunnel, set up from `deploy/host` (ADR 0147). [deploy/host/README.md](deploy/host/README.md) has the commands for a new server, for GitHub's way in, for a change to its settings, and for when something is wrong.
