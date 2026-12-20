# The store's deploy

The store runs on the server as one Compose project (`compose.prod.yml`, ADR 0146), and one command puts a commit there (ADR 0148). [host/README.md](host/README.md) sets up the server itself.

## Deploy a commit

On your Mac, from the repo's root, with the pull request merged:

```sh
git switch main && git pull
bash deploy/deploy.sh
```

It builds the commit's two images and pushes them, backs the store up, switches the server to the commit, and ends with `All good` from outside. The server asks for `ops`'s password, and for any setting the commit needs that it doesn't have. After a stop, put right what it names and run the same command again.

## Go back to the commit before

The server's last line names the commit it ran before. `ls -t /srv/artisankatha/production/commits`, as `deploy`, lists every one it has run. Give one to the server:

```sh
ssh -t artisankatha sudo bash /srv/artisankatha/production/switch.sh <the commit's whole SHA>
node deploy/live.mjs
```

Its images, its `compose.prod.yml` and its `Caddyfile` come back. The database keeps the newer commit's changes, so a migration only ever adds what the commit before can live with.

## Backups

Every night at 02:30, and before each deploy, the server puts an encrypted dump of the database in Cloudflare R2 and in Amazon S3 in Mumbai, and copies the new photographs to Mumbai (ADR 0149). A dump is locked for 30 days and goes a day or two later. The month's first is kept for eight years as well, under `monthly/`. The time in a dump's name is UTC: add 5:30 for India's. Nothing the server holds can delete one sooner. A dump opens with either of two keys, and the server has neither: each is in a password manager of its own.

HetrixTools emails you that "ArtisanKatha backups" is down when a night passes without a whole backup. Read why, put it right, and take one by hand:

```sh
ssh -t artisankatha sudo journalctl -u artisankatha-backup -n 30
ssh -t artisankatha sudo systemctl start artisankatha-backup
```

### Open a dump, once a month

A dump nobody has opened may not be a backup. Use each key in turn, one this month and the other the next.

1. Download the newest file of `dumps/`, from Cloudflare's dashboard (R2 › `artisankatha-backups`) one month and from Amazon's (S3 › `artisankatha-backups-mumbai`) the next.
2. Open it on your Mac, with the file of a key. Paste it from its password manager into a file first, and delete that file after.

   ```sh
   bash deploy/backup/open.sh <dump>.dump.age <key>
   ```

It says what the dump holds, and leaves nothing behind. Compare it with Admin: the pieces, the orders, and the time of the last change.

### Bring the store back from a dump

Whatever the store got after the dump is gone from it after this, so take the newest dump from before things went wrong. Open it as above first, and read what it holds. Then, from the Mac, send it to the server opened, and let the server put it in the database's place:

```sh
age --decrypt --identity <key> <dump>.dump.age | ssh artisankatha 'umask 077; cat >opened.dump'
ssh -t artisankatha sudo bash /srv/artisankatha/production/backup/restore.sh opened.dump
```

The second command loads the dump beside the store's database while the shop stays open, shows what each holds, and waits for you to type `restore`. The shop is then away for about half a minute. Either way, it deletes the opened dump from the server at the end.

Look at Admin's users after it. A dump brings back every Admin user, password and account as it was, the ones you removed since too.

What the store had before waits beside it. To bring that back:

```sh
ssh -t artisankatha sudo bash /srv/artisankatha/production/backup/restore.sh back
```

It holds customers' details, so once you are sure, delete it, as `deploy` in the project's folder. The second line deletes what `back` replaced:

```sh
docker compose exec -T postgres dropdb -U artisankatha --if-exists artisankatha_before </dev/null
docker compose exec -T postgres dropdb -U artisankatha --if-exists artisankatha_restored </dev/null
```

`restore.sh` refuses a second dump while the first one is there. If a restore stops halfway, its last line says what state the store is in and how to go on.

**After a stolen server**, trust no file by its name. A thief has the keys that add files, so one of `dumps/` may be theirs, with any time in its name. Delete both keys at the providers and make new ones. Then take a dump whose upload time, as the provider shows it, is from before the theft, and at Amazon the oldest version of it (**Show versions**). Open it with `open.sh` before anything else.

**On a new server**, set the server up ([host/README.md](host/README.md)), then run the first deploy below until it stops for the warehouse. Restore the dump in place of steps 2 and 3: it brings the warehouse, the Admin users and everything else. Then deploy again.

### Where the backups go, made once

| Where                                                 | What                                                                                                                                                                                                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cloudflare › R2                                       | A bucket `artisankatha-backups`, location Asia-Pacific, not public. Under its settings, two lock rules: prefix `dumps/` for 30 days, and `monthly/` for 2922 days. Two lifecycle rules that delete: `dumps/` after 31 days, and `monthly/` after 2923. |
| Cloudflare › R2 › API tokens                          | An Account API token with Object Read & Write on that bucket alone, with no end date.                                                                                                                                                                  |
| Amazon › CloudFormation, region Mumbai (`ap-south-1`) | A stack `artisankatha-backups` from the file `deploy/backup/aws.yml`: BucketName `artisankatha-backups-mumbai`, LockDays 30. It makes the bucket and the user `artisankatha-backups-mumbai-add`.                                                       |
| Amazon › IAM › that user                              | An access key.                                                                                                                                                                                                                                         |
| HetrixTools                                           | A cron job monitor "ArtisanKatha backups": schedule `30 2 * * *` in Asia/Kolkata, with 60 minutes of grace.                                                                                                                                            |

`settings.sh` asks for the two keys and the monitor's address at the next deploy. Your development accounts have the same, with one day in place of every number of days, as `store-dev-backups` and `artisankatha-dev-backups-mumbai`. Their names and keys go into `deploy/.env` (`.env.example`), and the Mac's store is then backed up with this, in a terminal where `IMAGE_TAG` is the commit that store runs (`docker ps` shows it):

```sh
(cd deploy && COMPOSE_FILE=compose.prod.yml:compose.mac.yml bash backup/backup.sh)
```

**A lost key**: the other one still opens everything. Make a new pair (`age-keygen -pq=false -o <file>`, the kind that Ubuntu's `age` knows), put its public half in `backup/keys.txt` in the lost one's place, and deploy. Keep the old one that is left until the last dump made for it has gone.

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

1. Make the places for the backups ("Where the backups go" above), then run the deploy. It asks for each setting only you have, and where each comes from is in `.env.example`. It then opens Admin alone and stops, because the store has no warehouse. The shop answers 502 until step 4.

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

6. Step 4 has taken the first backup. Open it on your Mac ("Open a dump" above).

## When Sentry emails you

Each email is one kind of failure, from the project `backend` or `storefront`. Open it, read the `label` and the ids beside it, then press Resolve once it is dealt with: the same failure later emails you again.

| `label`                             | What to do                                                                                                                                                                                                                                                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `razorpay_start_failed`             | Once can be one slow answer. Again and again, nobody can pay online: Razorpay is down (its status page says so), or refuses the key (`bash settings.sh RAZORPAY_KEY_SECRET`).                                                                                                                                          |
| `settle_failed`, `reconcile_failed` | A paid order isn't made yet. The store tries again every two minutes for half an hour, then every hour for three days: act if the same `attempt_id` still fails the next day. A cash order is never tried again, and its shopper has read that it wasn't placed; a second email about the same minute names the route. |
| `refund_failed`                     | Put right what Razorpay says, such as a low balance, then as `deploy` in the store's folder: `docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/refund-attempt.js <attempt_id> </dev/null`                                                                                                 |
| `refund_blocked`                    | The store was about to refund a payment whose order exists, and stopped. Look at both before you do anything: the order in Admin, the payment in Razorpay.                                                                                                                                                             |
| `razorpay_extra_payment`            | The shopper paid twice. Refund the payments named in `payments` in Razorpay's dashboard.                                                                                                                                                                                                                               |
| `cod_capture_failed`                | The courier holds the cash and the order reads unpaid. Open `/app/orders/<order_id>` in Admin and press Capture payment.                                                                                                                                                                                               |
| `courier_event_failed`              | Compare the parcel (`awb`) in Shiprocket with its order in Admin, and use Mark as delivered if a scan was lost.                                                                                                                                                                                                        |
| `tax_correction_failed`             | A credit note is missing. `/app/orders/<order_id>` in Admin shows the order's number. Run `tax-corrections.js -- --order <number>` the same way as `refund-attempt.js`.                                                                                                                                                |
| `email_not_sent`                    | Nothing sends that email later. SES's dashboard says why; write to the shopper yourself if it mattered. Many with `email-code` mean nobody can register.                                                                                                                                                               |
| none, with a `route` or a page      | A fault in the store. Read its stack, and the log at that minute. With neither, the backend survived a crash: read the stack, and restart it (`docker compose restart backend`), since only a process's first is reported.                                                                                             |
| any other, from `storefront`        | A page told a shopper less than it should. Many at once mean the backend was away.                                                                                                                                                                                                                                     |

Each server sends at most 12 of one kind in an hour, and 60 a day with no label. The log has them all.

### Check that the emails come, once after a new DSN

As `deploy`, in the store's folder. The backend sends one error on purpose:

```sh
docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/error-check.js </dev/null
```

The storefront reports when the backend doesn't answer for ten seconds, so hold the backend still that long and open a search. A visitor's page comes meanwhile with parts of it ten seconds late:

```sh
docker compose pause backend
curl -s -o /dev/null "https://artisankatha.com/search?q=check"
docker compose unpause backend
```

You get an email for `error_check` in `backend`, and one or more from `storefront`, such as `storefront_read_failed`, all with a `TimeoutError`. The first says `[email], [phone]` where the script wrote an address and a number. Then press Resolve on each. The backend reads `unhealthy` in `docker compose ps` for up to half a minute.

## When something is wrong

As `deploy`, in `/srv/artisankatha/production`:

- **The deploy stops at the dump**: it says which provider refused it, and nothing has changed. To deploy an urgent fix without a dump, run the command its last line gives.
- **The deploy stops at the database's changes, with a list of settings**: the backend refuses a value. `bash settings.sh <NAME>` asks for it again.
- **A container isn't healthy**: `docker compose ps` names it, and `docker compose logs --tail 50 <name>` says why.
- **The whole log**: as `ops`, `sudo journalctl -t artisankatha-production-backend-1 --since today`, the same for each container.
- **Start or stop the store**: as `ops`, `sudo systemctl start artisankatha-production`, or `stop`. Its data stays. Never `docker compose down -v`: it deletes the database.
