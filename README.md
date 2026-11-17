# ArtisanKatha

The store for handmade pieces from Bengal, built again from an empty folder.

## Run the check

```sh
npm ci
npm run check
```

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

Admin is at http://localhost:9000/app. `npm run test:integration` runs the backend's tests on Postgres.
