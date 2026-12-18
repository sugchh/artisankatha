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
