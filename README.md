# ArtisanKatha

The store for handmade pieces from Bengal, built again from an empty folder.

## Run the check

```sh
npm ci
npm run check
```

On GitHub the check runs as jobs at the same time (ADR 0142): `npm run check`, the backend's tests in two shards, the browser tests in four groups and the speed budget in four parts. To run one job's share on your Mac, name it as the workflow does: `E2E_PROJECTS="bag revalidate pause" npm run test:e2e`, or `LHCI_PART=2/4 npm run test:lhci`.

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
docker build -f apps/backend/Dockerfile --build-arg GIT_SHA=$IMAGE_TAG -t ghcr.io/sugchh/artisankatha-backend:$IMAGE_TAG .
docker compose -f deploy/compose.prod.yml -f deploy/compose.mac.yml run --rm migrate
docker compose -f deploy/compose.prod.yml -f deploy/compose.mac.yml run --rm seed
docker compose -f deploy/compose.prod.yml -f deploy/compose.mac.yml up -d --wait
```

The seed prints the publishable key: put it into `deploy/.env` before `up`. The first `up` builds the storefront's image with your public values. `down` stops the stack and keeps its data; `down -v` deletes it too.

## Deploy the store

With the pull request merged, `bash deploy/deploy.sh` puts `main`'s newest commit on https://artisankatha.com from your Mac (ADR 0148), and `node deploy/live.mjs` reads the live store from outside at any time. [deploy/README.md](deploy/README.md) has the first deploy, the backups, the way back to the commit before, and what to do when something is wrong.

## Set up the server

The store's server is one Ubuntu 26.04 machine behind a Cloudflare Tunnel, set up from `deploy/host` (ADR 0147). [deploy/host/README.md](deploy/host/README.md) has the commands for a new server, for a change to its settings, and for when something is wrong.
