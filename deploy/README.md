# The store's deploy

The store runs on the server as one Compose project (`compose.prod.yml`, ADR 0146), and one command puts a commit there (ADR 0148). [host/README.md](host/README.md) sets up the server itself.

## Deploy a commit

On your Mac, from the repo's root, with the pull request merged:

```sh
git switch main && git pull
bash deploy/deploy.sh
```

It builds the commit's two images and pushes them, switches the server to them, and ends with `All good` from outside. The server asks for `ops`'s password, and for any setting the commit needs that it doesn't have. After a stop, put right what it names and run the same command again.

## Go back to the commit before

The server's last line names the commit it ran before. `ls -t /srv/artisankatha/production/commits`, as `deploy`, lists every one it has run. Give one to the server:

```sh
ssh -t artisankatha sudo bash /srv/artisankatha/production/switch.sh <the commit's whole SHA>
node deploy/live.mjs
```

Its images, its `compose.prod.yml` and its `Caddyfile` come back. The database keeps the newer commit's changes, so a migration only ever adds what the commit before can live with.

## Read the live store from outside

```sh
node deploy/live.mjs
```

It changes nothing, so run it whenever you want to know.

## Change a setting

`settings.sh` is the one program that writes the server's `.env`. Become `deploy` first:

```sh
ssh -t artisankatha sudo -iu deploy
```

Then name the setting, and give the new value to the containers. It asks for an outside key, and makes a new secret when the name is one of the store's own:

```sh
cd /srv/artisankatha/production
bash settings.sh SES_SECRET_ACCESS_KEY
docker compose up -d --wait
```

`settings.sh` leaves `POSTGRES_PASSWORD` alone: the database keeps it too, and nothing outside the server can reach the database.

## The first deploy

1. Run the deploy. It asks for each setting only you have, and where each comes from is in `.env.example`. It then opens Admin alone and stops, because the store has no warehouse. The shop answers 502 until step 4.

2. Make your Admin user. Become `deploy`:

   ```sh
   ssh -t artisankatha sudo -iu deploy
   ```

   The next command prints a link that works once, for a day. Open it and choose a password:

   ```sh
   cd /srv/artisankatha/production
   docker compose exec -T backend npx --no-install medusa user --invite -e <your email> </dev/null |
     grep -o 'invite?token=[A-Za-z0-9._-]*' | sed 's|^|https://admin.artisankatha.com/app/|' | head -1
   ```

3. In Admin, under Settings > Locations & Shipping, create the warehouse: the address parcels are picked up from, the same as Shiprocket's pickup location, with the state as `in-wb` and the phone with `+91`.

4. Run the deploy again. It sets the store up with ordering paused, opens the shop, and ends with `All good`.

5. Ask the store what it still lacks, then send yourself its test email, both as `deploy` in the same folder:

   ```sh
   docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/setup-store.js -- --check </dev/null
   docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/email-check.js -- <your email> </dev/null
   ```

## When something is wrong

As `deploy`, in `/srv/artisankatha/production`:

- **The deploy stops at the database's changes, with a list of settings**: the backend refuses a value. `bash settings.sh <NAME>` asks for it again.
- **A container isn't healthy**: `docker compose ps` names it, and `docker compose logs --tail 50 <name>` says why.
- **The whole log**: as `ops`, `sudo journalctl -t artisankatha-production-backend-1 --since today`, the same for each container.
- **Start or stop the store**: as `ops`, `sudo systemctl start artisankatha-production`, or `stop`. Its data stays. Never `docker compose down -v`: it deletes the database.
