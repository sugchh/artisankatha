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
