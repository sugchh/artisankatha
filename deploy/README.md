# The store's deploy

The store runs on the server as one Compose project (`compose.prod.yml`, ADR 0146). Merging a release pull request releases the store, and GitHub then deploys the release to the server (ADR 0153). Nothing else reaches it, and your Mac builds no image for it. [host/README.md](host/README.md) sets up the server itself.

An agent runs this guide's commands when the owner asks, git's and GitHub's too. A step on the server runs from the owner's Mac, which holds `ops`'s key. The owner types every secret: the password `sudo` asks for, each value `settings.sh` asks for, a dump's key and the repository's secrets, since a key an agent types stays in its transcript (ADR 0156).

## Release the store

A release carries every merge since the one before. A merge that cuts no version deploys nothing: it waits on `main` for the next release. From the repo's root, cut the version on a branch, commit, and push:

```sh
git switch main && git pull
node scripts/changelog.mjs next
git switch -c release/<version>
node scripts/changelog.mjs cut <version>
git commit -am "chore: release <version>"
git push -u origin release/<version>
```

`next` names the version that `[Unreleased]` calls for. Open the pull request, and merge it once its check is green: `gh pr create --fill`, `gh pr checks --watch`, then `gh pr merge --squash`. A release pull request holds the cut and nothing else: the check refuses one that changes another file too, so a fix that must go out quickly is two pull requests, the fix and then its release.

The merge starts a run of **release**, under the repository's Actions. It checks the tag it makes, builds the three images, pushes the tag and makes the GitHub release, deploys the release, and reads the live store from outside, which ends with `All good`. The images take about 16 minutes every release: their cache holds only each image's final stage, so `npm ci` and the builds run again each time. The store is away while its new backend starts.

A run that fails says why on its page ("When a run fails" below). One that stopped before its tag is tried again from its own page, with **Re-run failed jobs**: a later merge never releases that version, since its notes wouldn't list the merge. Two runs wait for each other, and GitHub keeps one waiting and drops an older one that waits. Run a release dropped that way again from its page.

## The button

**Actions › release › Run workflow**, from `main`, with a release's tag, such as `v0.3.0`. The releases page lists them. It builds nothing: it reads the release's three images from the registry, deploys them as the release's own run did, and reads the live store from outside. The same button goes back to an earlier release, goes forward again, and finishes a release whose deploy stopped for a setting. The registry keeps each package's newest 30 releases, and holds no images of v0.1.0 or v0.2.0. From a terminal, `gh workflow run release.yml --ref main -f tag=<tag>` presses it.

## Go back

When a container isn't healthy after a deploy, the server starts the commit before again by itself, and the run fails and names both commits and the container. To go back for any other reason, press the button with the earlier release's tag.

When GitHub is down, go back from the Mac with what the server holds. `git fetch --tags && git rev-parse '<tag>^{commit}'` gives a release's commit, `ssh -t artisankatha sudo cat /srv/artisankatha/production/ran` lists the commits that have run healthy there, oldest first, and `ssh -t artisankatha sudo ls -t /srv/artisankatha/production/commits` every one whose files it has. Give one to the server:

```sh
ssh -t artisankatha sudo bash /srv/artisankatha/production/switch.sh <the commit's whole SHA>
node deploy/live.mjs
```

Its images, by the digests its release left, its `compose.prod.yml` and its `Caddyfile` come back, and a commit that has run healthy takes no backup. A commit the Mac's deploy command put on the server has no digests, and runs by its tag. The database keeps the newer commit's changes, so a migration only ever adds what the commit before can live with. Once GitHub is back, the button goes forward again.

**Back to v0.4.0 or before, ship none of the orders that this lists, and refund none, until you are forward again.** v0.4.0 knows one invoice for an order, and ships by the first it finds. The list has the orders that were edited or had their address corrected after their invoice, and got a new one (ADR 0192), and those with an invoice and no parcel, whose invoice an edit may have left out of date. The courier would collect the old amount, and a refund would get no credit note. As `deploy`, in the store's folder, before you go back or after it. `(0 rows)` means there is none:

```sh
docker compose exec -T postgres psql -U artisankatha -X <<'SQL'
select o.display_id, o.status, string_agg(d.number || ' ' || d.status, ', ' order by d.seq) as invoices
  from "order" o join tax_document d on d.order_id = o.id and d.kind = 'invoice' and d.deleted_at is null
 where o.deleted_at is null and o.status <> 'canceled'
 group by o.id, o.display_id, o.status
having count(*) > 1 or not exists
   (select 1 from order_fulfillment l join fulfillment f on f.id = l.fulfillment_id
     where l.order_id = o.id and l.deleted_at is null and f.deleted_at is null and f.canceled_at is null)
 order by o.display_id;
SQL
```

**Back to v0.4.0 or before, look at the open parcels in Shiprocket as well, before you go back and again once you are forward.** A courier's scan that the store couldn't take waits on its shipment, and is tried again by itself (ADR 0192). v0.4.0 knows nothing of that: nobody takes such a scan while it runs, and one that fails meanwhile is lost, though Sentry still emails you `courier_event_failed`. An order can then read as on its way when its parcel has arrived, and its cash as unpaid. Once you are forward, the scans that waited are taken by themselves within some minutes. Where an order still says less than Shiprocket does, press Mark as shipped, and then Mark as delivered, as far as the parcel got. Do nothing for one that came back until you are forward: only then is there Receive the parcel.

## Backups

Every night at 02:30, and before it deploys a commit that has never run healthy there, the server puts an encrypted dump of the database in Cloudflare R2 and in Amazon S3 in Mumbai, and copies the new photographs to Mumbai (ADR 0149). A dump is locked for 30 days and goes a day or two later. The month's first is kept for eight years as well, under `monthly/`. The time in a dump's name is UTC: add 5:30 for India's. Nothing the server holds can delete one sooner. A dump opens with either of two keys, and the server has neither: each is in a password manager of its own.

HetrixTools emails you that "ArtisanKatha backups" is down when a night passes without a whole backup. Read why, put it right, and start one:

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

**While it waits, and once it is done**, go through "After the database went back to an earlier moment" below: its first step comes before you type `restore`.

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

**On a new server**, set the server up ([host/README.md](host/README.md)), then follow the first deploy below until it stops for the warehouse. Restore the dump in place of steps 3 and 4: it brings the warehouse, the Admin users and everything else. Then press the button again.

### After the database went back to an earlier moment

A database brought back from a dump, or rewound, has the store of one moment. Razorpay, Shiprocket, the shoppers and their emails are of now. The rows know nothing of what happened in between: orders, payments and refunds, cancellations, parcels, the numbers given out, the pieces sold. Nobody can be told what isn't there, so take these steps in their order, with an agent, and keep ordering paused until the last. Until then ship, refund and cancel only what a step names.

The commands run as `deploy`, in the store's folder, all in one terminal. Set these three in it first. The commands read them, and stop when one is missing. The moment is in India's time. For a dump, write the time in its name as it stands there, such as `2026-12-22T210004Z`:

```sh
moment='2026-12-23 02:30'
new=artisankatha_restored
before=artisankatha_before
```

**1. Before you type `restore`: pause ordering, and have the numbers go on.** The new database waits beside the store's, and the store starts on it at your word. Its jobs then make orders within two minutes. So do this in a second terminal while the command waits. First pause ordering, in the store that still runs and in the new database:

```sh
for database in artisankatha "${new:?}"; do
  docker compose exec -T postgres psql -U artisankatha -X -d "$database" <<'SQL'
update store set metadata = metadata || '{"ordering_paused": true}' where metadata ? 'ordering_paused';
SQL
done
```

It answers `UPDATE 1` twice, and on a new server `UPDATE 0` may come first. No new order starts from then on. **Press nothing in Admin from here until a step says so**: it would be written in the database that goes. Then have the new database take over what the store's own has given out: the last order number, the invoices, and the numbers of the credit notes. Twenty order numbers are left out, since a shopper who is at their bank right now still gets an order. An invoice is a GST record, and its parcel may be on its way, so it comes over whole:

```sh
given="$(docker compose exec -T postgres psql -U artisankatha -XAt -c 'select max(display_id) from "order"' </dev/null)"
docker compose exec -T postgres psql -U artisankatha -X -d "${new:?}" -v given="${given:?}" <<'SQL'
select setval(pg_get_serial_sequence('"order"', 'display_id'), greatest(:given, (select max(display_id) from "order"), 1000) + 20) as last_number;
SQL
docker compose exec -T postgres psql -U artisankatha -XAt -c "copy (select to_jsonb(tax_document) from tax_document) to stdout" </dev/null |
  docker compose exec -T postgres psql -U artisankatha -X -d "${new:?}" -v ON_ERROR_STOP=1 \
    -c "create temp table given (doc jsonb)" -c "copy given from stdin" \
    -c "insert into tax_document select (jsonb_populate_record(null::tax_document, doc)).* from given where doc->>'kind' = 'invoice' on conflict do nothing" \
    -c "insert into tax_document (id, kind, series, financial_year, seq, number, status, issued_at)
        select 'tax_skipped_' || (doc->>'id'), doc->>'kind', doc->>'series', doc->>'financial_year', (doc->>'seq')::int, doc->>'number', 'skipped', (doc->>'issued_at')::timestamptz from given on conflict do nothing"
```

On a new server, or when the store's own database doesn't open or has no order, nothing there can say what was given out. Leave a hundred of each number out instead:

```sh
docker compose exec -T postgres psql -U artisankatha -X -d "${new:?}" <<'SQL'
select setval(pg_get_serial_sequence('"order"', 'display_id'), greatest((select max(display_id) from "order"), 1000) + 100) as last_number;
with year as (select to_char(day, 'YY') || '-' || to_char(day + interval '1 year', 'YY') as name from (select now() at time zone 'Asia/Kolkata' - interval '3 months' as day) today),
     next as (select kind, series, digits, coalesce((select max(seq) from tax_document where series = one.series and financial_year = year.name), 0) + 100 as seq, year.name
                from year, (values ('invoice', 'AK', 6), ('credit_note', 'AKCN', 5)) one (kind, series, digits))
insert into tax_document (id, kind, series, financial_year, seq, number, status, issued_at)
select 'tax_skipped_' || series || '_' || seq, kind, series, name, seq, series || '/' || name || '/' || lpad(seq::text, digits, '0'), 'skipped', now() from next
returning number;
SQL
```

**2. Type `restore`, and wait 15 minutes.** The shop opens with ordering paused, as Admin's Settings, Store shows. If it doesn't, pause it there at once. The store finishes by itself what was under way at that moment: it makes the order of a payment that nobody had confirmed, and may send an email a second time.

**3. Ask what the store had before**, when that database opens. This lists every order that was placed, changed, sent or cancelled since the moment. Keep the list for the steps below:

```sh
docker compose exec -T postgres psql -U artisankatha -X -d "${before:?}" -v since="${moment:?}" <<'SQL'
set time zone 'Asia/Kolkata';
select 'AK-' || o.display_id as number, to_char(o.created_at, 'DD Mon HH24:MI') as placed, to_char(o.canceled_at, 'DD Mon HH24:MI') as cancelled, a.provider as paid,
       (select string_agg(p.data->>'razorpay_payment_id', ', ') from payment p join order_payment_collection c on c.payment_collection_id = p.payment_collection_id where c.order_id = o.id and p.deleted_at is null) as payment,
       (select round((s.totals->>'current_order_total')::numeric, 2) from order_summary s where s.order_id = o.id and s.version = o.version and s.deleted_at is null) as comes_to,
       (select string_agg(distinct case c.change_type when 'edit' then 'EDITED' else 'ADDRESS OR EMAIL' end, ', ') from order_change c where c.order_id = o.id and c.status = 'confirmed' and c.change_type in ('edit', 'update_order') and c.updated_at >= :'since'::timestamptz) as make_again,
       (select string_agg(concat_ws(' ', s.sr_order_ref, s.awb, s.stage, s.last_status_label), ', ' order by s.created_at) from shipment s where s.order_id = o.id and s.deleted_at is null) as parcel,
       (select string_agg(concat_ws(' ', round(r.amount, 2), r.note), ', ' order by r.created_at) from refund r join payment p on p.id = r.payment_id join order_payment_collection c on c.payment_collection_id = p.payment_collection_id where c.order_id = o.id and r.deleted_at is null) as refunds,
       (select string_agg(concat_ws(' ', r.status, to_char(r.received_at, 'DD Mon')), ', ') from "return" r where r.order_id = o.id and r.deleted_at is null) as returns,
       (select string_agg(number, ', ' order by seq) from tax_document d where d.order_id = o.id and d.deleted_at is null) as documents,
       (select string_agg(i.quantity || ' × ' || l.title, ', ') from order_item i join order_line_item l on l.id = i.item_id where i.order_id = o.id and i.version = o.version and i.deleted_at is null) as pieces
  from "order" o left join payment_attempt a on a.id = o.metadata->>'attempt_id'
 where o.deleted_at is null and (greatest(o.created_at, o.updated_at, o.canceled_at) >= :'since'::timestamptz
    or exists (select 1 from shipment s where s.order_id = o.id and s.updated_at >= :'since'::timestamptz))
 order by o.created_at;
SQL
```

**What `make_again` names, make again in Admin now**, on each order that Admin still has and that isn't cancelled: the edit, with the pieces that the list has, or the address. `comes_to` is then what Admin says too. Do the same with a return that you see only here, before its refund. Without that, step 5 cancels the invoice that travels with the parcel.

**4. Compare Razorpay with the store.** This asks Razorpay for every payment and refund since the moment, and changes nothing. It looks from an hour before, since Razorpay dates a payment by its beginning, and a shopper can be at their bank for a while:

```sh
docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/compare-razorpay.js -- --since "${moment:?}" </dev/null
```

Go through what it lists, and run it once more at the end. Razorpay's dashboard has the shopper's email and phone beside each payment.

| It says                      | What to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Money the store doesn't know | Its order was placed after the moment, and is gone. Look for the shopper's parcel in Shiprocket. If it has left, keep the money. If it hasn't, refund the payment in Razorpay's dashboard, and write to the shopper that they can order again once ordering is open.                                                                                                                                                                                                            |
| Money Razorpay only holds    | Nothing. It goes back by itself within days.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Orders whose money went back | You had cancelled the order, or refunded all of it. Press Cancel order: the store finds the refund at Razorpay, writes it down and sends nothing. If its parcel had left, go by the next row instead.                                                                                                                                                                                                                                                                           |
| Refunds the order lacks      | One line is one refund. Press Refund on that payment **once**, for the amount of one line. The store finds every refund of the payment at Razorpay, writes them all down and sends nothing. Pressed for the sum of its lines, it does the same. Then stop, also when the payment has a second line, and also when Admin answers in words and offers to press again: another press can send new money. Reload the order: it shows them all. Its shopper gets those emails again. |
| Second payments              | Refund each in Razorpay's dashboard.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Orders made long after       | The store has just made this order again, under a new number. Look for its payment's id on step 3's list: the number beside it is its first. If that one has a parcel, or Shiprocket has one for this buyer since the moment, it was sent. Then don't press Create shipment: a second parcel would go. The store has no button for a parcel that it didn't book, so leave the order as it stands, and write its first number into its Metadata in Admin.                        |
| Left to the store            | Run it again in an hour. A refund that Razorpay refuses stays here for as long as the store tries it, and `refund_failed` tells you why.                                                                                                                                                                                                                                                                                                                                        |

**5. Compare Shiprocket with Admin.** In its panel, list the orders since the moment, by their `AK-` numbers. Shiprocket keeps every number it has had, a cancelled one too.

- **Admin has the order, still to be sent**: its parcel was booked after the moment. Make its edit or its address again first, if step 3 names one: the store takes a parcel over only when its amount, its way to pay, its buyer and its PIN code are the order's. Then press Create shipment. It looks under the order's number, finds its own parcel and books no second one. If the parcel was delivered meanwhile, press Mark as shipped and Mark as delivered: a cash order's cash is then recorded.
- **Create shipment says that Shiprocket already has another order of that number**: read what it says of that one.
  - **It is cancelled**: you had cancelled that courier. Press Create shipment once more. It looks under AK-…-2 the same way: it takes over a parcel that you had booked there since, and books one when there is none. Without this press, a paid order is never sent.
  - **It isn't cancelled, and it is this order's buyer**: stop there. The next press would book a second parcel. Look again for an edit or an address that step 3 names. If there is none, leave the order as it stands.
  - **It isn't cancelled, and it is another buyer**: press once more. This order is booked as AK-…-2.
- **Its courier was cancelled in Shiprocket, and the order stands**, on step 3's list or in Admin: it is still to be sent. Go by the point above, and press twice.
- **It is cancelled in Shiprocket, and you had cancelled the order itself**, as step 3's list says: press Cancel order. Without the list, ask the shopper.
- **Admin has no order of that number**: it was placed after the moment, and its parcel goes on without the store. Of a cash order's money the accountant hears from you.
- **Admin says that a parcel is on its way, and Shiprocket that it was delivered**: press Mark as delivered.

**6. Look after the cash orders.** Razorpay knows nothing of them. Cancel those that step 3 lists as cancelled. A refund that you sent by UPI since is on its list with the UTR: press Refund again with that UTR as the note, and send nothing. Without that list, call the shopper of every cash order again before you pack it, also one that Admin shows as confirmed. A cash order that is gone altogether is on step 3's list and in your new-order alerts: write to its shopper.

**7. Take the pieces that were sold since out of stock.** They read as available again. In Admin's Inventory, lower each one that step 3 lists on an order which Admin doesn't have, or that you find in Shiprocket or your alerts. A promotion's uses have come back too, so a code with one use can be used again: look at each under Promotions. Look also at what you had changed yourself: pieces, prices, photographs, Admin's users. A shopper who registered since has no account, and registers again.

**8. Send the accountant** the numbers that the register lists as skipped, with the invoices of the orders that are gone. On a new server say too that the 99 numbers before each skipped one were left out, and which invoices you know to have been given in that time.

**9. Close again each account that was closed since.** It is back, with all its details. This lists them from the database of step 3, and Delete on each customer's page in Admin closes them:

```sh
docker compose exec -T postgres psql -U artisankatha -X -d "${before:?}" -v since="${moment:?}" <<'SQL'
set time zone 'Asia/Kolkata';
select '/app/customers/' || customer_id as page, to_char(closed_at, 'DD Mon HH24:MI') as closed
  from closed_account where closed_at >= :'since'::timestamptz order by closed_at;
SQL
```

A page that says not found is of an account that was made since the moment, and is gone already. Without that database, go by the shoppers' letters that asked for it.

**10. Open ordering**, in Admin under Settings, Store, once each line of steps 4 and 5 is dealt with. Step 4 goes on listing the money that you keep for an order that is gone. A payment for such an order can still come, from a window that was open: `razorpay_unknown_payment` tells you.

**`restore.sh back` is a step back in time as well**: what the store did since the restore is gone after it. Go through the same steps, with these three set in place of the ones above. The moment is when you had typed `restore`, and the two databases have changed names:

```sh
moment='2026-12-23 11:40'
new=artisankatha_before
before=artisankatha_restored
```

### Where the backups go, made once

| Where                                                 | What                                                                                                                                                                                                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cloudflare › R2                                       | A bucket `artisankatha-backups`, location Asia-Pacific, not public. Under its settings, two lock rules: prefix `dumps/` for 30 days, and `monthly/` for 2922 days. Two lifecycle rules that delete: `dumps/` after 31 days, and `monthly/` after 2923. |
| Cloudflare › R2 › API tokens                          | An Account API token with Object Read & Write on that bucket alone, with no end date.                                                                                                                                                                  |
| Amazon › CloudFormation, region Mumbai (`ap-south-1`) | A stack `artisankatha-backups` from the file `deploy/backup/aws.yml`: BucketName `artisankatha-backups-mumbai`, LockDays 30. It makes the bucket and the user `artisankatha-backups-mumbai-add`.                                                       |
| Amazon › IAM › that user                              | An access key.                                                                                                                                                                                                                                         |
| HetrixTools                                           | A cron job monitor "ArtisanKatha backups": schedule `30 2 * * *` in Asia/Kolkata, with 60 minutes of grace.                                                                                                                                            |

The next deploy names the two keys and the monitor's address among the settings the server lacks, and `settings.sh` takes them ("Change a setting" below). Your development accounts have the same, with one day in place of every number of days, as `store-dev-backups` and `artisankatha-dev-backups-mumbai`. Their names and keys go into `deploy/.env` (`.env.example`), and the Mac's store is then backed up with this, in a terminal where `IMAGE_TAG` is the commit that store runs (`docker ps` shows it):

```sh
(cd deploy && COMPOSE_FILE=compose.prod.yml:compose.mac.yml bash backup/backup.sh)
```

**A lost key**: the other one still opens everything. Make a new pair (`age-keygen -pq=false -o <file>`, the kind that Ubuntu's `age` knows), put its public half in `backup/keys.txt` in the lost one's place, and release it. Keep the old one that is left until the last dump made for it has gone.

## Read the live store from outside

```sh
node deploy/live.mjs
```

It changes nothing, so run it whenever you want to know. It also tries the server's own ports, which must be closed, at `SERVER_ADDRESS` when your shell sets it, and otherwise at the address `~/.ssh/config` gives `artisankatha`.

## Change a setting

`settings.sh` is the one program that writes the server's `.env`, and no deploy asks for anything. When the server lacks a setting only you have, such as a key a new commit needs, the deploy stops before anything changes and names each one with the command that sets it, to run as `ops`. Without a name, the command asks for every one the server lacks, one after another:

```sh
ssh -t artisankatha sudo -u deploy bash /srv/artisankatha/production/settings.sh <NAME>
```

Then press the button with the release's tag, or re-run the run's failed jobs.

To change a setting the store already has, become `deploy` first:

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

On a new server, once it is set up ([host/README.md](host/README.md)):

1. Make the places for the backups ("Where the backups go" above), then press the button with the newest release's tag. The deploy stops before anything changes, and names every setting only you have. Give them all; where each comes from is in `.env.example`:

   ```sh
   ssh -t artisankatha sudo -u deploy bash /srv/artisankatha/production/settings.sh
   ```

2. Press the button again. The deploy opens Admin alone and stops, because the store has no warehouse. The shop answers 502 until step 5.

3. Make your Admin user. Become `deploy`:

   ```sh
   ssh -t artisankatha sudo -iu deploy
   ```

   The next command prints a link that works once, for a day. Open it and choose a password:

   ```sh
   cd /srv/artisankatha/production
   docker compose exec -T backend npx --no-install medusa user --invite -e <your email> </dev/null |
     grep -o 'invite?token=[A-Za-z0-9._-]*' | sed 's|^|https://admin.artisankatha.com/app/|' | head -1
   ```

4. In Admin, under Settings > Locations & Shipping, create the warehouse: the address parcels are picked up from, the same as Shiprocket's pickup location, with the state as `in-wb` and the phone with `+91`.

5. Press the button again. The deploy sets the store up with ordering paused and opens the shop, and the run ends with `All good`.

6. Ask the store what it still lacks, then send yourself its test email, both as `deploy` in the same folder:

   ```sh
   docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/setup-store.js -- --check </dev/null
   docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/email-check.js -- <your email> </dev/null
   ```

7. Step 2's deploy takes no backup, since the store has no database yet. Step 5's takes one, before it sets the store up. Take one of the store as it is now, then open it on your Mac ("Open a dump" above):

   ```sh
   ssh -t artisankatha sudo systemctl start artisankatha-backup
   ```

## When Sentry emails you

Each email is one kind of failure, from the project `backend` or `storefront`. Open it, read the `label` and the ids beside it, then press Resolve once it is dealt with: the same failure later emails you again.

| `label`                             | What to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `razorpay_start_failed`             | Once can be one slow answer. Again and again, nobody can pay online: Razorpay is down (its status page says so), or refuses the key (`bash settings.sh RAZORPAY_KEY_SECRET`).                                                                                                                                                                                                                                                                                                                                                                                                        |
| `settle_failed`, `reconcile_failed` | A paid order isn't made yet. The store tries again every two minutes for half an hour, then every hour for three days: act if the same `attempt_id`, or `razorpay_order_id`, still fails the next day. After the three days it gives the payment back by itself, and the shopper gets an email. "No order was made, and the payment went back" is over already: that email is on its way, so only find out in the log why the order failed. A cash order is never tried again, and its shopper has read that it wasn't placed; a second email about the same minute names the route. |
| `refund_failed`                     | With an `attempt_id`: a payment that became no order. Its error says which of the cases in "Refunds" below it is. So does the error with an `order_id`, for a refund of that order. Unless it speaks of cash, or of a part that had been marked as paid, don't send the shopper the money by UPI: it still goes through the store, and they would be paid twice.                                                                                                                                                                                                                     |
| `refund_blocked`                    | The store was about to refund a payment whose order exists, and stopped. Look at both before you do anything: the order in Admin, the payment in Razorpay.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `cancel_unfinished`                 | A Cancel order stopped in the middle, as when the backend died, and the store couldn't finish it. Open `/app/orders/<order_id>` in Admin. If it isn't cancelled, press Cancel order again: nothing is given back twice.                                                                                                                                                                                                                                                                                                                                                              |
| `razorpay_extra_payment`            | The shopper paid twice, or paid for an order that you cancelled before the store had its payment: the error says which. Refund the payments named in `payments` in Razorpay's dashboard. One that reads Authorized there can't be refunded: leave it, and don't capture it, and it goes back by itself within days.                                                                                                                                                                                                                                                                  |
| `razorpay_unmatched_payment`        | Razorpay holds a payment (`payments`) of another amount than the order it was for. No order comes of it, and the store doesn't give it back. Refund it in Razorpay's dashboard and write to the shopper. Then look at the account's settings there: a payment that is higher by a fee means that the fee is charged to customers, and then no payment online makes an order until you turn that off.                                                                                                                                                                                 |
| `razorpay_unknown_payment`          | Razorpay holds a payment (`payments`) on an order (`razorpay_order_id`) that nothing in the store names. No order comes of it, and the store doesn't give it back. After a restore it is an order of the time that the database lost, or a payment in a window that was open meanwhile: step 4 of "After the database went back to an earlier moment" says what to do. If `started_as` doesn't begin with `pa_`, the store never asked for it: it is a payment link of yours, or of another shop on the same Razorpay account.                                                       |
| `payment_not_captured`              | The order at `/app/orders/<order_id>` reads paid online, and Razorpay only holds its money: Admin shows the payment as Authorized. Create shipment refuses it. The store tries to take the money every two minutes for half an hour, then every hour for three days, so act if it still fails the next day. Look the payment up in Razorpay. If the money went back to the shopper, cancel the order and write to them.                                                                                                                                                              |
| `limit_reached`                     | An account has filled one of its limits, or orders in cash again after several of its parcels came back. Nothing is broken, and the store refuses what is past a limit by itself. `kind` says which it is, and `customer_id` whose: open `/app/customers/<customer_id>` in Admin, and go through "An account at its limit" below.                                                                                                                                                                                                                                                    |
| `cod_capture_failed`                | The courier holds the cash, and `/app/orders/<order_id>` in Admin still shows it as Outstanding amount. Put right what the error says. The store then records it by itself, within the hour, until 3 days after the delivery. Press Capture payment if it can't wait, when Admin offers it. It offers none for a payment that reads Captured or Canceled: "Money that stays outstanding" below has those, and the error that no try gets past.                                                                                                                                       |
| `capture_not_recorded`              | An order paid online reads Captured at `/app/orders/<order_id>` in Admin, with its whole amount Outstanding. Razorpay has the money. Put right what the error says. The store then records the payment by itself, within the hour, until 3 days after the order. "Money that stays outstanding" below is for after that. Receive no return of it before: Admin would reckon it wrongly. "Has been canceled" never clears by itself: go through it with an agent (ADR 0168).                                                                                                          |
| `courier_event_failed`              | A scan of the parcel (`awb`) couldn't be written on its order. The store keeps it and takes it by itself: within five minutes once you confirm or cancel a change that the report says is open, and otherwise within the hour, for three days. If it reports that it gives the scan up, or that it **couldn't keep** it, nothing takes it later: compare the parcel in Shiprocket with its order in Admin, and press Mark as shipped, and then Mark as delivered, as far as it got.                                                                                                  |
| `scan_unmatched`                    | A scan of one of the store's parcels, under an AWB (`awb`) that no order here has. The store changed nothing, and tells you once for each AWB. Look at the order that the report names in Shiprocket. If the parcel has the other AWB there that the report gives, there is nothing to do: the store follows that one. Otherwise it is on its way without the store. When its order (`order_id`) is cancelled in Admin, ask Shiprocket to bring it back. When Admin has no such order, a restore lost it: go by "After the database went back to an earlier moment" above.           |
| `delivered_then_returned`           | The courier said it had delivered the parcel (`awb`), and has now brought it back to the warehouse. Look in Shiprocket which is true. If the parcel is back, go through "A parcel that came back after it was delivered" below: Admin offers the shopper money that nobody paid.                                                                                                                                                                                                                                                                                                     |
| `returned_not_refunded`             | The parcel of `/app/orders/<order_id>` is back in the warehouse. The shopper paid online, and still waits for the amount that the report names. Go through "A parcel that came back to the warehouse" below. The email comes once a day until all of it has gone, the delivery included, each from an issue of its own. If you made the refund in Razorpay's dashboard, press Refund in Admin all the same: the store finds it there, writes it on the order, and sends no other.                                                                                                    |
| `parcel_outgrown`                   | The order was edited, or its address corrected, once its parcel (`awb`) was booked, and the courier knows nothing of it. The report says what the courier has. Go through "A parcel that no longer matches its order" below.                                                                                                                                                                                                                                                                                                                                                         |
| `courier_order_unknown`             | Shiprocket has, or may have, an order under the number that the report names: the store booked it and never had an answer, and the order was then cancelled, or booked under another number. It has no courier, and costs nothing as it stands. Look at it in Shiprocket's panel, and if its buyer is this order's, cancel it there, so that nobody ships it from the panel.                                                                                                                                                                                                         |
| `tax_correction_failed`             | A credit note is missing, or a cancelled order's invoice still stands. Put right what the error says. The store then issues it by itself, within the hour, until 3 days after the refund, the return or the cancellation. To do it now, or later, read the order's number at `/app/orders/<order_id>` in Admin and run `tax-corrections.js -- --order <number>` the same way as `refund-attempt.js`. "More than its invoice has left" never clears by itself: ask the accountant.                                                                                                    |
| `email_not_sent`                    | Nobody got that email. `template` says which it is, and `order`, when there is one, opens in Admin at `/app/orders/<order>`. SES's dashboard says why. An order's or refund's is tried again every hour for 3 days, as below. Write to the shopper yourself if it can't wait. A code (`email-code`) or a password link (`password-reset`) has one try. Many with `email-code` mean nobody can register.                                                                                                                                                                              |
| `order_gone`                        | An order that its shopper paid for, or read was placed, isn't there any more: a database that stops answering while an order is made can do that. The store makes it again within minutes, under a new number, or gives the payment back, and the shopper gets an email of either. There is nothing to do for an order paid online. A cash one whose piece was sold meanwhile isn't made again: when Admin has no new order of that shopper, tell them. `order_id` is the order that went.                                                                                           |
| `half_made_order`                   | An order isn't whole. The backend died while it made it, or a piece of it isn't reserved. The store finishes what it can by itself (ADR 0193), and this is what it can't. The reports stop after 3 days, repaired or not. `kind` says which of three it is: go through "A half-made order" below with an agent.                                                                                                                                                                                                                                                                      |
| `order_unreadable`                  | An order (`order_id`) can't be shown on its shopper's pages, and Your orders names it by its number alone. The cause says what is missing. Without an address, give it one in Admin, at `/app/orders/<order_id>`. With no pieces, as after an edit that took out the last, cancel the order. For anything else, go through it with an agent. The report comes each time the shopper opens the list.                                                                                                                                                                                  |
| `follow_ups_failed`                 | The job that does what orders are still owed stopped before its first, or couldn't note that one failed or was reported. It runs again five minutes later, so once is nothing to act on. If it keeps coming, nothing sends an email that a crash lost: read its error, and the log at that minute.                                                                                                                                                                                                                                                                                   |
| `job_silent`                        | One of the store's two jobs (`job`) has ended no run for over 15 minutes. The shop goes on selling. Meanwhile late payments wait (`reconcile-payment-attempts`), or emails that a crash lost and refunds that Razorpay refused (`finish-follow-ups`). If the report says that Redis doesn't answer, or `docker compose ps` shows Redis or Postgres unhealthy, put that right. Otherwise restart the backend (`docker compose restart backend`), which ends a run that hangs: both run again within ten minutes. If the email comes again, go through the log with an agent.          |
| `redis_emptied`                     | Redis lost all it kept while the backend ran, and with it the schedules of the store's two jobs. The backend has scheduled them again by itself, and within about 15 minutes they do what the lost events left. Find out why Redis was emptied. If you had just refunded or cancelled an order that you made in Admin, or received its return, run `tax-corrections.js` for it, as below.                                                                                                                                                                                            |
| none, with a `route` or a page      | A fault in the store. Read its stack, and the log at that minute. With neither, the backend survived a crash: read the stack, and restart it (`docker compose restart backend`), since only a process's first is reported.                                                                                                                                                                                                                                                                                                                                                           |
| `checkout_confirm_failed`           | A shopper came back from Razorpay's window, and the backend couldn't confirm the payment. `status` has its answer, and with none it gave none. The shopper reads that the payment is being confirmed, or, when they closed the window, that they closed it. The store looks at it again by itself within minutes, and `settle_failed` or `reconcile_failed` tells you if that fails. If this one keeps coming, the backend is down or refuses the storefront: read both logs.                                                                                                        |
| any other, from `storefront`        | A page told a shopper less than it should. Many at once mean the backend was away.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

The store tries an order's emails, its credit notes and a delivered order's cash again by itself, 8 times in all over about 2 hours. Sentry hears of the last try alone, and the log has each.

A job then looks after them, every five minutes (ADR 0168), until 3 days after the order, the parcel, the delivery, the cancellation, the return or the refund they are about. An email that nothing ever sent, as after a crash, goes within about 15 minutes. An email that failed, a missing credit note and cash that isn't recorded are tried from 3 hours on, once an hour, and the log has each try that fails. A payment online that a crash left off its order is recorded within about 15 minutes, and tried once an hour if that fails. An order's refunds are looked at for 30 days, and one that waits for you until you have dealt with it: "Refunds" below has them. The job sends no shipped email for a parcel that has been delivered. It also reports each half-made order, once an hour, and each order paid online whose parcel is back and whose money isn't, once a day for as long as that is so.

The job leaves an order you made in Admin alone. Its events do its credit notes, with the same 8 tries. If the backend died just as you refunded or cancelled such an order, or received its return, nothing says that the credit note is missing. Run `tax-corrections.js` for it, as in the table: it issues only what is missing.

What fails every hour sends you one email, at its first. Sentry hears of it twice a day from then on, so its latest event says whether it still fails today. Press Resolve only once it has stopped: the next day's would email you again. It also stops when its 3 days are over, repaired or not, so open the order in Admin before you press Resolve. An issue that is open can gather a second order without an email, so look at the ids of its latest events too. `refund_failed`, `returned_not_refunded` and `job_silent` are the exceptions: each order, each payment that made no order, and each job has an email of its own each day.

Sentry's plan takes 5,000 a month, so each server sends only so many (ADR 0150). Of an order, an attempt or a parcel it sends the same words twice a day, whatever else fails. Of `limit_reached` and `razorpay_start_failed` it sends 12 a day. Of everything that a visitor can set off, the failures with no label and most of the `storefront`'s, it sends 60 a day in all, and 12 of one kind in an hour. The log has every one.

### An account at its limit

One account can hold, order in cash and get back only so much at one time (ADR 0195). `limit_reached` comes with the press that fills a limit, once a day for each mailbox and each `kind`. The account isn't stopped yet: the next press is, and its shopper reads why, from when it goes again, and what else they can do. Each account has an issue of its own for each limit, so an open one never hides the next account. More than 12 in a day are in the log alone.

| `kind`          | What the account did                                                                                     | What it can still do                                            |
| --------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `unpaid_holds`  | Pressed Pay 6 times in 24 hours, and paid none within the ten minutes that its pieces are held.          | Order in cash. Pay online once the first is a day old.          |
| `payments_back` | Pays online for the third time in 24 hours, after two payments that went back since the bag had changed. | Order in cash. After a third, pay online a day after the first. |
| `cash_orders`   | Has 3 cash orders on their way, or its mobile number has, from whichever accounts.                       | Pay online. Order in cash again once one arrives.               |
| `parcels_back`  | Orders in cash again, after 3 or more of its cash parcels, or its number's, came back in 90 days.        | Everything: it is at no limit.                                  |

- **Most are honest.** Six unpaid holds are most often a bank or a UPI app that says no: look the account's payments up in Razorpay, which gives a reason for each that failed. Write to the shopper, and offer cash on delivery if the bag is up to ₹5,000.
- **`cash_orders` and `parcels_back` say how many cash parcels came back** to the warehouse in the last 90 days, of the account or to its number, whichever is more. The courier is paid both ways for each. With several, ask on the confirming call why, before you press Create shipment, and cancel the order if you don't trust it. `parcels_back` comes at most once a week for each mailbox.
- **Accounts of one mailbox count together** (ADR 0210): emails that differ only in a part from a `+` on, or at Gmail in their dots. The report then names every account of the mailbox, so look at the orders and payments of each. The one in `customer_id` is the one that pressed. One marked "(closed)" has no page any more (ADR 0217): find its orders by the shopper's email.
- **For cash orders, look at the three in Admin.** Cancel one that the shopper didn't mean, or whose number doesn't answer or says that it isn't theirs. It stops counting at once. So does one that you mark as delivered. A parcel that the courier lost counts for as long as its order stands: when it can't be cancelled any more, use the group below.
- **Many accounts in a few hours**, with new email addresses and the same pieces, are no shoppers. Pause ordering if they keep the shop's pieces off sale, and go through it with an agent.

To let an honest shopper through, put them into the customer group **No payment limits**: in Admin, Customers, then Customer Groups, and make the group once, under exactly that name. The three limits stop counting for them from their next press, and for that account alone: another account of the same mailbox needs the group too. Take them out again once their orders are placed. An online order of more than 10 pieces, and a payment online after 3 in one hour that nobody paid, are refused to them too. Cash on delivery stays open.

### A shopper who asks to have their account closed

Close it only for an email that comes from the account's own address. In Admin open Customers, then the shopper, then **Delete** in the menu at the top, and type their email. It is for good (ADR 0217): their name, email, mobile number, addresses, bags and every way they sign in are erased, and they are signed out everywhere. Their orders, invoices and the emails about them stay for eight years, and an order on its way goes on as before. Tell the shopper so. The order's page in Admin has their name and email as ever, and the list of orders shows a dash.

- **"Nothing was deleted."** says why: a payment of theirs is open or being checked, could still arrive, or is going back to them. Press Delete again when it says. For one that hasn't gone back, see to that refund first, by its `attempt_id`, as "Refunds" below has it.
- **"An unknown error occurred."**, or a customer who is still there after Delete: press it again. It goes on from where it stopped.
- **Delete by hand what the store can't**: their letters in your inbox, the new-order alerts once those orders have arrived, their WhatsApp chat, and any export from Admin with their details in it that you saved on your computer.
- **After you add a piece to one of their orders**, Customers lists their email again, as a guest without an account: Medusa makes that record for the edit. Delete it there once the order is done with.
- **Razorpay and Shiprocket** keep what they were given for a payment or a parcel, by their own rules.
- Accounts of the same mailbox, such as one with a `+` in its email, are accounts of their own: delete each that the shopper names.

### Refunds

Refund an order's payment in Admin, under Payments on its page. The store asks Razorpay first what it holds already, and sends nothing that would go twice (ADR 0191). When a press sends nothing, Admin says why.

- **A parcel that the courier brought back**: go through "A parcel that came back to the warehouse" below.
- **When a piece comes back, receive it first, then refund it.** Admin offers the money as soon as you ask for the piece back. Refunded then, it offers the same money again once you receive the piece. The store refuses both, and names what is really owed now. To give more than that all the same, choose a refund reason and press Refund again. **"This order owes nothing more for the pieces that came back"** asks the same (ADR 0198): look at the order's refunds under Payments, and choose a reason only if you want to give more. The store asks once for each amount, and says all its reasons at once. When only some of the pieces came, refund those, though Admin says "Cannot receive more items than what was requested to be returned" just after Save. The others can come later. Admin has no button for them, so open the page that you received the first ones on again, by its address, `/app/orders/<order_id>/returns/<return_id>/receive`: your browser's history has it.
- **"Razorpay gave no clear answer"** says neither that the refund went nor that it didn't. Leave it, and don't make it in Razorpay's dashboard as well: both could go. Admin lists it under Payments as if it had gone. Within about 15 minutes the store finds out. If it went, it stays there, and its shopper gets the email. If not, it goes from the list, and Sentry emails you `refund_failed`, which says whether to press again.
- **"An earlier press for the same amount had no answer"**: Razorpay refused this press, and says why first, such as a low balance. Of the press before it nobody knows yet, as above.
- **"… went after all"**, **"Razorpay already held a refund of …"** or **"… went back already, and you may not have read so yet"**: that money has gone, by an earlier press, by the store's own doing or from Razorpay's dashboard. The store asks for a refund reason before it sends another of the same amount.
- **"Press Send it again once more if the … is still to go"**: some of this payment went back that you may not know of yet, such as from Razorpay's dashboard. Look at the order's refunds under Payments, and press again if that money wasn't for this refund.
- **"Razorpay already made a refund of …"** names a refund of this amount that went, and when (ADR 0198). Look at the order's refunds under Payments. If the shopper is to get that amount once more, choose a refund reason and press Refund again. The store asks so however long ago that refund was, until you send another.
- **"An unknown error occurred."**, **"… so it was given up"**, or no answer at all from Admin: reload the order and look at its refunds under Payments before you press again. What went is there.
- **"Razorpay had failed the ₹… refund that the order shows already, so this press sent that one again"**: the shopper gets that one now. The store asks for a refund reason before it sends another of the same amount.
- **"Something stopped this refund halfway"**: as for "Razorpay gave no clear answer".
- **"Another refund or cancellation of this order, or a shipment of it, was under way"**, and **"A refund, a cancellation or a shipment of this order is under way"** when you open an edit or a return, can last for a minute after the backend has crashed. Reload the order, and press again.
- **"… is on this order already"**: you have written down this UPI transfer before. Each transfer has a UTR of its own. When its first amount was typed too low, press Refund with what the transfer came to in all. Admin then names what is missing. Press Refund for that alone, with a refund reason and the same UTR.
- **"This payment was marked as paid"**: the shopper sent you that part by UPI, so you send it back the same way. Then press Refund on that payment with only the transfer's UTR as the note. The shopper gets an email with the UTR.
- **"This order has an edit, a return or a claim that isn't finished"**: confirm it or cancel it on the order's page, and press Refund or Cancel order again. Just after you confirm a return or a claim, Admin's page sometimes opens a second one by itself, with no pieces in it. The box at the order's top then asks you to go on with it, and Receive items says that a change is in progress. Press Cancel Return, or Cancel Claim, in that box: the one you confirmed stays. A Receive items counts only once a piece is typed in: press Save there, or Cancel. With no piece in it the store closes it by itself (ADR 0197). If you were about to type, the page says **"This receive isn't open any more"**: reload it, and type the pieces again.

`refund_failed` with an `attempt_id` is the refund of a payment that became no order. Sentry emails you each day that it fails, until 30 days are over. In Razorpay's dashboard the attempt's id is the receipt of its order, where the payment is. It is one of these:

- **Razorpay refused it, in its own words, or gave no clear answer for an hour.** Put it right, such as a low balance. The store tries again by itself: each hour for 3 days, then once a day until 30 days are over. The shopper's page says that the refund is taking longer than usual, and they get an email when it goes. A refund of the whole payment that you make in Razorpay's dashboard is taken for it.
- **It was never sent**: Razorpay isn't configured, or the attempt names no payment. Set the keys (`bash settings.sh RAZORPAY_KEY_SECRET`), or go through it with an agent. The store tries again as above.
- **"Razorpay took the refund and failed it afterwards"**: the shopper's bank sent it back, and nothing sends it again until you do (ADR 0200). Look at the refund in Razorpay's dashboard, which has the reason. If it still reads failed there, run `refund-attempt`. The shopper has read that their refund started, and no second email goes, so write to them if it goes on failing.

To send one now, or after the 30 days, as `deploy` in the store's folder: `docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/refund-attempt.js <attempt_id> </dev/null`. It sends nothing that has gone already.

`refund_failed` with an `order_id` is one of these:

- **Razorpay refused it, or couldn't be reached.** A refusal is in Razorpay's own words. The order is cancelled. Put it right, such as a low balance. The store tries again each hour for 3 days, then once a day until 30 days after the cancellation. Order operations says how much is still to go, and the line goes by itself once it has gone. To send it now, press Refund on the order's payment for that amount: Admin's form starts with the whole payment, which is too much when a part went back before. When Order operations says **"The store has stopped trying"**, only that press sends it. The cancelled email has told the shopper that the refund hasn't started, and they get another when it has.
- **"Razorpay took a refund and failed it afterwards"**: the shopper's bank sent it back. Nothing sends it again until you do, on a cancelled order too (ADR 0199). Open `/app/orders/<order_id>` in Admin, and look at the refund in Razorpay's dashboard, which has the reason. If it still reads failed there, press **Send it again** under Order operations. It goes once, however often you press. The error and Order operations both say how much is still to go. If they name another amount that went back from the dashboard, only you know whether that was for this one too: press only if it wasn't. You are told every day until it goes. If the shopper has the money another way, press **Dismiss** beside it: the emails stop, and Send it again stays. The shopper has read that their refund started, and no second email goes, so write to them if it goes on failing.
- **It never reached Razorpay**. Its error says what else went back since. Nothing: press Refund again if it is still to go, unless you have pressed it since. The same amount, made in Razorpay's dashboard: that is taken for it, and there is nothing to do unless you meant both. Another amount from the dashboard: only you know whether that was for this one too, so press Refund for it only if it is still to go as well. You are told every day until a refund of that amount goes or you cancel the order (ADR 0200), and Order operations lists it until then. If it isn't to go any more, press **Dismiss** there.
- **"Another run has had this order's refunds in hand for longer than any may"**: nothing of them is done until you restart the backend. No run should last that long, so go through it with an agent afterwards.
- **A cancelled order's cash is still with the store**: send it by UPI, then press Refund with the UTR as the note. The shopper gets an email with the UTR. If nobody ever paid it, since somebody pressed Capture payment before the parcel, send nothing: have the store take the payment back with `undo-capture.js`, as in "An order that Create shipment refuses" below. The reports then stop.
- **Part of a cancelled order had been marked as paid**: Admin shows a refund of it, and nobody sent it. Their cancelled email and the order's page say "We'll send the other ₹1,499 to you by UPI". So if the shopper paid it, send it, and write to them with the UTR: no email of the store's follows. You are told of this one once.

You can also make a refund in Razorpay's dashboard, but not one that Admin was asked for and that nobody knows of yet: press Refund again for that. On a cancelled order that still owes money the store finds it within the hour, and on any other the next time you press Refund, Cancel order or Create shipment. It then writes it on the order and emails the shopper.

### What Admin offers and the store refuses

Admin is Medusa's own, and offers a few things that would put an order's money wrong. Each says so and changes nothing.

- **"With Carry over promotions on …"**, in a claim or an exchange: switch it off again. The order keeps the prices that it was placed at.
- **"This payment is for …, and order #… owes …"**, at Mark as paid: the order was edited, or marked as paid already, since you opened its page. Reload it: the button is there only while something is owed.
- **"This piece is taxed at 18%, and the order's delivery at 5%"**, as you add a piece with Edit order, change its price or confirm the edit. The delivery was taxed at the highest rate in the order, and a dearer piece would make its invoice wrong. Have the shopper order it on its own. A piece at the same rate or a lower one goes in.
- **"This piece isn't sold with cash on delivery"**, on a cash order: have the shopper order it on its own and pay online.
- **"This order would come to … Cash on delivery goes up to ₹5,000."**, on a cash order, as you add a piece with Edit order, change a number or a price, or confirm the edit. The courier would collect more than the store takes in cash. Make the edit smaller, and have the shopper order the rest online. The field goes on showing the number that you typed: New total says what the edit has. An order that comes to more than ₹5,000 already can still be made smaller.
- **"This piece has no GST rate class"**: open the piece under Products, pick its class in Listing details, and add it again.
- **"This order was charged …, so a new piece would be taxed another way"**: you corrected the address into another state. Have the shopper order the piece on its own. This order isn't shipped either: see "… and its address is in … now" under "An order that Create shipment refuses" below.
- **"The store can't send a new piece on a claim or an exchange"**, as you save a piece under Outbound: press Cancel Claim or Cancel Exchange. Then press Create return in its place, receive the piece and refund it, and have the shopper order the other one in the shop.
- **"The store charges delivery once, as the shopper orders"**, as you pick a Return shipping in a claim or an exchange: go on without it. Create return says nothing as you pick one: it isn't saved either, and the return goes through without it. The field is empty unless somebody made a return option under Settings > Locations & Shipping, and the store needs none.
- **"The store makes no draft orders"**: have the shopper order in the shop. To write an order down for somebody on the phone, there is no way in Admin.
- **"The store makes no order of a draft"**, on a draft from before: delete it. Nothing in it can be changed.
- **"The store has no store credit"**, **"The store runs its workflows by itself"**, **"A payment is opened for exactly what the order still owes"**, **"… is captured whole"** and **"A parcel is cancelled, shipped or delivered on its order's page"** come only to a program that uses Admin's API. Use Admin's own buttons.

### An order that won't cancel

Cancel order says why, and nothing was cancelled or given back:

- **"All fulfillments must be canceled before canceling an order"**. Its parcel is booked. If the courier hasn't collected it, press Cancel on the fulfilment first, which cancels the courier, and then Cancel order.
- **"A shipment of this order is being created right now"**. Reload the order in a minute. If its parcel was booked meanwhile, go on as above.
- **"A courier is booked for this order as AK-…"**. Create shipment had stopped halfway, and Shiprocket won't cancel its courier, or can't be reached. Press Cancel order again a little later. If it goes on, cancel that order in Shiprocket's panel, and press once more.
- **"This order has an edit, a return or a claim that isn't finished"** and **"Another refund or cancellation …, or a shipment of it, was under way"**: as under "Refunds" above.

**"An unknown error occurred."** is another matter: it can come after the money went back. Reload the order. If it isn't cancelled within about 10 minutes, press Cancel order again: nothing is given back twice.

### A half-made order

The backend died in the moment between saving an order and recording its payment, or a piece of an order isn't reserved (`half_made_order`, ADRs 0164 and 0193). Go through it with an agent. Go by the order's newest report: the store finishes some by itself within a few minutes, and the next report may then name another `kind`. The database's statements run as `deploy`, in the store's folder, and each answers `UPDATE 1`. Any other answer means that the order isn't what this page says: stop there.

**`kind` is `no_payment`**: the order is real, and nothing on it says how it was paid. Until something does, its shopper's Your orders page doesn't open. If it was paid online, Razorpay holds the money, and its event may still add the payment, which the store then records. Admin may list an earlier payment of the same bag under Payments, Captured or Refunded. It isn't this order's, and the store gives it back by itself. Create shipment refuses the order until it has a payment of its own. Don't press Mark as paid, which writes the payment down as cash, so that a refund would send nobody anything. Don't cancel it yet either: with no payment on it, no money would go back.

1. Have Admin offer to look for the payment. This moves no money:

   ```sh
   docker compose exec -T postgres psql -U artisankatha -X <<'SQL'
   update payment_session set status = 'pending_authorization'
   where status = 'pending' and payment_collection_id in
     (select payment_collection_id from order_payment_collection
      where order_id = '<order_id>' and deleted_at is null);
   SQL
   ```

2. Open `/app/orders/<order_id>` and press **Check status** under Payments. The store asks Razorpay and writes down what it finds: an order paid online then reads Captured, and a cash order Authorized. If it shows an error, stop, and look for the order's payment in Razorpay's dashboard.

3. Look at each piece under Summary. If one reads **Not allocated**, the shop can sell it to somebody else: go through `no_reservation` below before anything else.

4. The confirmation and your alert go within five minutes, if every piece reads Allocated and the order is under 3 days old. To cancel the order after all, do it now as you would any other: its refund goes out.

**`kind` is `no_reservation`**: the order is real and has its payment, and nothing keeps a piece of it. The backend died before it reserved the piece, and somebody bought the last one before the store could reserve it again. Or its reservation was deleted in Admin. Create shipment refuses the order until the piece is reserved, and its confirmation and your alert wait. Its shopper sees the order in Your orders all the same.

1. Open `/app/orders/<order_id>`. Under Summary, the piece reads **Not allocated**. If every piece reads Allocated, there is nothing left to do.

2. Look for the piece, or for another like it. If you have one that Inventory doesn't count as available, raise its stock there first. Then press **Allocate items** under Summary, choose the warehouse, and press Allocate items. The confirmation and your alert go within five minutes, if the order is under 3 days old. Create shipment then takes the order.

3. If there is none, cancel the order in Admin, as you would any other. What was paid goes back, and the cancelled email is the only one the shopper gets about it: write to them yourself and say why. To send the order's other pieces instead, take this one out with Edit order, and refund its price.

**`kind` is `leftover_copy`**: this order is a copy that nothing paid for, and it holds its pieces. `attempt_order` names the order that stands. `none` means that nothing was ordered: the shopper read that their cash order wasn't placed, or their payment goes back to them.

1. Open the copy, `/app/orders/<order_id>`. Under Payments it lists none. If it lists one, stop: it is a whole order that the store hasn't finished with, and cancelling it would give the money back. `reconcile_failed` then says why.

2. Unless it reads `none`, open `/app/orders/<attempt_order>` too. It has the same shopper and the same pieces, and it is the one to pack.

3. Cancel the copy in Admin. Its pieces are for sale again, and the hourly reports stop. The shopper gets no email.

4. Hide the copy straight after, so that the shopper's Your orders page opens again:

   ```sh
   docker compose exec -T postgres psql -U artisankatha -X <<'SQL'
   update "order" set deleted_at = now() where id = '<order_id>' and status = 'canceled'
     and not exists
       (select 1 from order_payment_collection link
        join payment on payment.payment_collection_id = link.payment_collection_id
        where link.order_id = "order".id
          and link.deleted_at is null and payment.deleted_at is null)
     and not exists
       (select 1 from payment_attempt
        where payment_attempt.order_id = "order".id and payment_attempt.deleted_at is null);
   SQL
   ```

   An order that isn't cancelled, that has a payment, or that its payment attempt names (a `no_payment` one) answers `UPDATE 0` and stays.

   Left for over 2 hours, the copy's cancelled email comes to you as `email_not_sent`. There is nothing to send.

5. Take the payment's link off the copy too. Without it, a payment that still waits for its order (`settle_failed` with "Cannot create multiple links") makes it within the hour. This one answers `UPDATE 1`, or `UPDATE 0` when the copy had no link:

   ```sh
   docker compose exec -T postgres psql -U artisankatha -X <<'SQL'
   update order_payment_collection set deleted_at = now()
   where deleted_at is null and order_id =
     (select id from "order" where id = '<order_id>' and deleted_at is not null);
   SQL
   ```

### An order whose GST is wrong

Until ADR 0190 a bag could keep the wrong GST, and its order with it. No order placed since then can. An order with SGST twice, in place of CGST and SGST, can't be shipped or invoiced: Create shipment shows an error. One with the old rate, after a piece's price crossed ₹2,625, ships as any other, and its invoice names too little GST. What the shopper paid is right in both.

These statements run as `deploy`, in the store's folder. The first two only read. Take a backup before the third (`sudo systemctl start artisankatha-backup`).

1. List the orders whose tax lines no sale has. None is good:

   ```sh
   docker compose exec -T postgres psql -U artisankatha -X <<'SQL'
   with line as (
     select distinct oi.order_id, t.item_id as what, i.title as piece, t.id, t.code, t.rate
       from order_line_item_tax_line t join order_item oi on oi.item_id = t.item_id and oi.deleted_at is null
       join order_line_item i on i.id = t.item_id where t.deleted_at is null
     union all
     select distinct s.order_id, m.id, 'Delivery', t.id, t.code, t.rate
       from order_shipping_method_tax_line t join order_shipping s on s.shipping_method_id = t.shipping_method_id and s.deleted_at is null
       join order_shipping_method m on m.id = t.shipping_method_id where t.deleted_at is null
   )
   select o.display_id, o.created_at::timestamptz(0), o.status, l.piece, string_agg(l.code || ' ' || l.rate, ', ' order by l.id) as tax_lines,
          exists (select 1 from tax_document d where d.order_id = o.id and d.kind = 'invoice' and d.deleted_at is null) as invoiced
     from line l join "order" o on o.id = l.order_id
    where o.deleted_at is null and not o.is_draft_order
    group by o.id, o.display_id, o.created_at, o.status, l.what, l.piece
   having not (string_agg(l.code, ',' order by l.code) = 'IGST'
            or (string_agg(l.code, ',' order by l.code) = 'CGST,SGST' and count(distinct l.rate) = 1))
    order by o.created_at;
   SQL
   ```

2. List the orders with a piece at another rate than its GST class and its price give. It goes by the class the piece has today, so a piece whose class you changed since comes up too:

   ```sh
   docker compose exec -T postgres psql -U artisankatha -X <<'SQL'
   with line as (
     select distinct oi.order_id, i.id, i.title, i.product_id, i.unit_price, oi.quantity from order_item oi
       join "order" o on o.id = oi.order_id and o.version = oi.version join order_line_item i on i.id = oi.item_id where oi.deleted_at is null and oi.quantity > 0
   ), taxed as (
     select l.*, (select sum(t.rate) from order_line_item_tax_line t where t.item_id = l.id and t.deleted_at is null) as charged,
            l.unit_price - coalesce((select sum(a.amount) from order_line_item_adjustment a where a.item_id = l.id and a.deleted_at is null and a.version = (select version from "order" where id = l.order_id)), 0) / l.quantity as price
       from line l
   )
   select o.display_id, o.created_at::timestamptz(0), t.title, t.price, d.gst_rate_class, t.charged,
          case d.gst_rate_class when 'flat_3' then 3 when 'flat_5' then 5 when 'flat_18' then 18 else case when t.price > 2625 then 18 else 5 end end as due,
          exists (select 1 from tax_document x where x.order_id = o.id and x.kind = 'invoice' and x.deleted_at is null) as invoiced
     from taxed t join "order" o on o.id = t.order_id join product_product_catalog_product_details k on k.product_id = t.product_id and k.deleted_at is null
     join product_details d on d.id = k.product_details_id
    where t.charged is not null and o.deleted_at is null
      and t.charged <> case d.gst_rate_class when 'flat_3' then 3 when 'flat_5' then 5 when 'flat_18' then 18 else case when t.price > 2625 then 18 else 5 end end
    order by o.created_at;
   SQL
   ```

3. For an order from the first list whose `tax_lines` are two SGST at one rate, put the CGST back. Set the order's number in the first line. It answers `UPDATE 1`, or as many as the list has rows for that order. Then ship it as any other:

   ```sh
   docker compose exec -T postgres psql -U artisankatha -X -v number=1042 <<'SQL'
   update order_line_item_tax_line set code = 'CGST', description = 'CGST', updated_at = now()
    where id in (
      select min(t.id) from order_line_item_tax_line t
       where t.deleted_at is null
         and t.item_id in (select oi.item_id from order_item oi join "order" o on o.id = oi.order_id where o.display_id = :number)
       group by t.item_id
      having count(*) = 2 and count(distinct t.rate) = 1 and bool_and(t.code = 'SGST'));
   SQL
   ```

For any other order on either list, go through it with an agent before you ship it. If `invoiced` says `t`, ask the accountant first: its invoice is a GST record.

### An order that Create shipment refuses

What the courier collects, plus what the store holds for the order, has to be what the order comes to (ADR 0192). When it isn't, Create shipment and Resume shipment say both amounts, and book nothing. They refuse a few other orders too. Find the words it used:

- **"The store holds … for it already"**, on a cash order. Its cash reads as paid, and the courier would collect it again. If the shopper did pay you by UPI, send it back by UPI first. Then have the store take the payment back, as `deploy` in the store's folder. It moves no money, and refuses an order whose parcel the courier delivered:

  ```sh
  docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/undo-capture.js <order_id> </dev/null
  ```

  Press Create shipment again: the courier collects the whole amount. If the script says that the order records no cash as paid, somebody pressed Mark as paid: cancel the order, and have the shopper order again. The cancelled email says that what was marked as paid goes back to them by UPI. Send it if they had paid it, and write to them if they hadn't.

- **"… would never be paid"**, on an order paid online. You added something with Edit order and the shopper hasn't paid for it. The courier can't collect a part. Take the added piece out again with Edit order, and ship the order as it was paid. Or cancel it, and have the shopper order everything again and pay online. When neither will do, as an exception: ask the shopper to send you the rest by UPI, press **Mark as paid** under Summary once it has come, and create the shipment. That part is then yours to send back, should the order be cancelled or refunded. With "the store holds ₹0", the payment isn't captured: press **Capture payment** under Payments, which takes what Razorpay holds, or writes down that Razorpay took it already.

- **"Refund the shopper … in Admin, then create the shipment"**. You took something off with Edit order. The refund goes out by the button it names, and no credit note follows, since the invoice will say the new amount. Always edit first and refund second. The other way round, Medusa takes the money off the order twice, and Create shipment says that the order comes to too little. Press Refund for what Admin offers: it names what is still owed. Refund that, and the order adds up again. When it says that nothing more is owed, don't refund it again: cancel the order, and have the shopper order again.

- **"A refunded order is not shipped"**. Nothing is left of what the shopper paid for the pieces. Cancel the order.

- **"Razorpay has given back … that the store didn't know of"**. Somebody refunded it in Razorpay's dashboard, or the store was brought back from a dump of before the refund. The order shows the refund now. If the order had been cancelled, or everything went back, press Cancel order. If it was a part, and the parcel should go, press Create shipment again: its invoice says what is left. With "Something of this order's refunds couldn't be finished", look at its `refund_failed` in Sentry first ("Refunds" above): a refund that Razorpay had failed may still be yours to send.

- **"Razorpay can't be reached"**, or **"wouldn't say what it holds"**. Nothing was booked. Try again in a few minutes. If it goes on, look the payment up in Razorpay's dashboard. Don't send the parcel by another way before you have seen there that the money is still with the store.

- **"… so it was given up"**, also from Mark as shipped, Mark as delivered and the fulfilment's Cancel. The database or a service stopped answering for 5 minutes. Reload the order, and press again if the step isn't done. The store finds what the courier has already, and books no second one.

- **"… that isn't finished"**. Admin has an edit, a return, a claim, an exchange or a transfer of this order open, perhaps in another tab. Open the order: the box at its top has Continue and Cancel, and a transfer has its Cancel under Activity. Then press again. If the courier was booked by then, the words name it, and Resume shipment goes on with it.

- **"Shiprocket couldn't say whether the courier … still stands"**. Press Resume shipment again in a few minutes.

- **"… and its address is in … now"**. You corrected the address into another state, and the order's GST was charged for the first one. If the correction was a mistake, put the address back. If the shopper does want the parcel there, cancel the order, which gives back what they paid, and have them order again with the new address.

- **"… has its parcel already … isn't in it"**. Go through "A parcel that no longer matches its order" below.

- **"… that Razorpay hasn't answered for yet"**. Nobody knows whether the last refund went. Do nothing. Within about 15 minutes the store finds out, and Create shipment then takes the order, or says what is left to do.

- **"… is being cancelled"**. A Cancel order stopped in the middle, and the store finishes that within about 10 minutes. If the order still stands after that, Sentry has emailed you `cancel_unfinished`.

- **"… until every piece is reserved"**. Go through `no_reservation` under "A half-made order" above.

- **"… has no payment of its own"**. Go through `no_payment` there.

- **"The invoice can't be replaced"**. You edited the order after its invoice. The store cancels such an invoice and issues a new one by itself, but not one of an earlier month, which that month's GST return may have, nor one that a credit note answers. The same words come when you moved the address into another state. If only the credit note of a refund was missing, the store has issued it by itself before it says this. Cancel the order, and have the shopper order again.

- **"Shiprocket already has another order AK-…"**. Shiprocket holds an order of another buyer under this number, such as one of the old store's or of a day that a restore lost, or a cancelled one. It never makes a second order under a number. Look at it in Shiprocket's panel. If it is this order after all, with the same buyer and pieces, and isn't cancelled, cancel it there, or two couriers come for one parcel. Then press Create shipment: it is booked as AK-…-2.

- **"The courier's part is done, but the order couldn't be written just now"**. The backend or its database stopped in the middle. Reload the order. While it says that nothing was sent though the parcel is booked, Order operations shows **Resume shipment**: press it, and no second courier is booked. If you'd rather not send it, press Cancel on the fulfilment. Each finishes what the other left, and the courier's first scan does the same as Resume shipment.

- **"… has nothing left to send: its pieces are in the fulfilment of AK-…, whose courier is cancelled"**. Press Cancel on that fulfilment, then Create shipment: the parcel is booked as AK-…-2.

- **"… the parcel has more pieces than the order"**. You took a piece out while the parcel was in that state. Cancel the fulfilment, then press Create shipment again.

An edited order's shipment starts afresh by itself, with a new invoice and as AK-…-2, when the first press had failed or you had cancelled the parcel. So does one whose address or phone number you corrected, once for each correction. An e-way bill made from the first invoice is no good for the new one: the press stops again, and you make another from the new invoice. Once its parcel is booked, cancel the parcel before you edit the order or its address: the courier goes on to where, and collects what, it was booked for.

Edit order itself refuses a number with **"With 2 of them, each … would cost …, which is taxed at 18%"**. The added piece costs the full price, so each piece would cost more than ₹2,625, where a saree's GST goes from 5% to 18%, and the invoice would still say 5%. Leave the number as it was bought, and have the shopper order the other pieces in an order of their own. If Confirm says so, the edit was open already: cancel it. What it says of a new piece, and of a cash order that would come to more than ₹5,000, is under "What Admin offers and the store refuses" above.

### A parcel that no longer matches its order

You edited the order, or corrected its address, once its parcel was booked (`parcel_outgrown`). The courier knows nothing of it. The report says how many pieces it has, and what it collects.

- **The parcel hasn't been picked up yet.** Open the order in Admin, cancel the fulfilment, which cancels the courier, and press Create shipment again. The new parcel has the new address and pieces, and a new invoice. If the order was paid online and pieces were added, the shopper pays the rest by UPI first, and you press Mark as paid.

- **It is on its way, and the address was wrong.** Ask Shiprocket to change the address of the AWB: its panel does that for some couriers, and its support for others. If it can't, the parcel comes back as returned to origin.

- **It is on its way, and pieces were added.** No second parcel can take them: the store books one for an order. Take them out again with Edit order, and have the shopper order them on their own. If they had paid for them and you had marked that as paid, send it back by UPI, and press Refund on that payment with the UTR as the note. No credit note follows, since no invoice had them. Do this before the parcel arrives if you can.

### A parcel that came back to the warehouse

The shopper refused it, or couldn't be reached. Order operations says "Returned to origin", and has the button **Receive the parcel** until its pieces are in. Admin's own Create return stays grey, since the parcel was never delivered, and Mark as delivered is refused.

1. Press **Receive the parcel** once you have the parcel. Admin opens its Receive items page, with every piece filled in. If some are damaged, lower the number to the whole ones, and type how many are damaged behind the button beside it. Press Save. The whole ones go back in stock, and the credit note goes out by itself.
2. **Paid online**: now refund what the order was paid with, less what went back already. Admin fills in the price of the pieces alone: type the amount with the delivery. When a part had gone back before, the store first says that less is owed: choose a refund reason, and press Refund again for the same amount. The credit note goes out with it. Until all of it is refunded, the shopper's page says "We'll refund" with what is left, and Sentry emails you `returned_not_refunded` once a day. **Cash on delivery**: press nothing more. Nobody paid, and nobody owes anything. Admin can go on offering Capture payment, or Mark as paid for the delivery's ₹99: leave them, the store refuses both.

If you leave the page before Save, press Receive the parcel again: it goes on with the same return.

### A parcel that came back after it was delivered

The courier's Delivered was wrong, and the shopper has neither the parcel nor, for cash, paid for it (`delivered_then_returned`).

- **Paid online**: press Receive the parcel, then refund, as above.

- **Cash on delivery**: at the Delivered, the store recorded cash that nobody paid. Admin offers it to the shopper once the pieces are received: don't press Refund. Ask Shiprocket whether the courier collected anything. If not, have the store take it back with `undo-capture.js`, as under "An order that Create shipment refuses", and only then press Receive the parcel. Its credit note goes out by itself, and nobody owes anything. If the pieces were received before that, run `undo-capture.js` all the same: it issues the credit note too.

### A parcel marked as delivered by mistake

Somebody pressed Mark as delivered on a cash order's parcel that is still on its way, and the store recorded its cash. Run `undo-capture.js` for the order, as under "An order that Create shipment refuses". It asks Shiprocket first, and takes the cash back only when the courier hasn't delivered the parcel. The order reads as on its way again, and the real delivery records the cash. The shopper's page says so too.

### A payment written down twice

Before the release with ADR 0192, a Capture payment pressed in the very second of a delivery could write the cash down twice. Admin then shows the order's whole amount as owed to the shopper, and offers to refund it: don't. Look for such orders once, as `deploy` in the store's folder. `(0 rows)` means there is none:

```sh
docker compose exec -T postgres psql -U artisankatha -X <<'SQL'
select "order".display_id, "order".id, count(*) from order_transaction line
join "order" on "order".id = line.order_id
where line.reference = 'capture' and line.deleted_at is null
group by "order".id, "order".display_id, line.reference_id having count(*) > 1;
SQL
```

For each, run `undo-capture.js` as above. It takes back the extra lines and nothing else. If somebody has pressed that refund already, stop, and go through it with an agent.

### Money that stays outstanding

An order that was paid still shows an Outstanding amount under Summary, and Admin's Capture payment is no help. Four things leave it so:

- **The order is cancelled.** Leave it as it is. The money that it kept goes back by itself, also when its payment was recorded only after you cancelled it. `refund_failed` tells you of each try that fails: "Refunds" above has those. Once its payment shows a refund under Payments, what stays outstanding in Admin means nothing.

- **The payment reads Captured**, and the order isn't cancelled. It was half recorded. The store finishes it by itself: a cash order's from 3 hours after the delivery until 3 days after it, and one paid online from about 15 minutes after the payment until 3 days after the order. On a cash order, leave a payment by Razorpay beside the cash alone: it is an earlier one of the same bag, and the store gives it back by itself. After the 3 days, and for an order you made in Admin, run this as `deploy`, in the store's folder. It moves no money, asks Razorpay for nothing, and refuses an order with no payment that reads Captured:

  ```sh
  docker compose run --rm -T migrate npx --no-install medusa exec ./src/scripts/finish-capture.js <order_id> </dev/null
  ```

- **The error is "You cannot capture more than the authorized amount".** The capture was written and the payment wasn't told, so every later try is refused, Admin's button too. With an agent, as `deploy` in the store's folder, tell the payment. It answers `UPDATE 1`:

  ```sh
  docker compose exec -T postgres psql -U artisankatha -X <<'SQL'
  update payment set captured_at =
    (select max(created_at) from capture where payment_id = payment.id and deleted_at is null)
  where captured_at is null
    and exists (select 1 from capture where payment_id = payment.id and deleted_at is null)
    and payment_collection_id in
      (select payment_collection_id from order_payment_collection
       where order_id = '<order_id>' and deleted_at is null);
  SQL
  ```

  The payment then reads Captured, as above: the store records the rest within the hour, or you run `finish-capture.js` once the 3 days are over.

- **The error says that the payment "has been canceled".** A piece came back before the cash was recorded. Medusa cancelled the payment of the whole order, and asks for the pieces that stayed in a new one. The courier has collected the whole sum all the same.

  1. Open the order in Admin and press **Mark as paid** under Summary, for what is still outstanding. The hourly reports stop.
  2. Send the shopper the price of what came back by UPI, and tell them. Don't press Refund for it: its credit note went out with the return, and a refund in Admin writes a second one.

  An order that somebody edited in Admin once its parcel was booked says the same though nothing came back. The courier collected what the parcel was booked for, which the invoice says. If the order comes to more than that now, take the added pieces out with Edit order first: Mark as paid writes down the whole amount that is outstanding, and nobody paid for those. Then press **Mark as paid**, and that is all. One edited before its parcel, and booked before the release with ADR 0192, needs Mark as paid alone.

  If every piece came back, the credit note took back the delivery too. Leave out the first step, and send the shopper the whole sum. The reports end 3 days after the delivery.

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

## When a run fails

Each failure is an error on the run's page, with the lines that say more above it. Once it is put right, **Re-run failed jobs** (`gh run rerun <run> --failed`) goes on from where the run stopped.

- **The check refuses the release pull request**: it cuts a version and changes another file too. Split it: the change in a pull request of its own, then the cut.
- **A merge ends with a notice that the version has no tag**: an earlier push added it, and that push's run stopped. Re-run that one, the release's own run.
- **The tag check refuses the release**: its line says why, and what to do next. A commit that came from no merged pull request, or from one whose head has no successful `check`, is named, with its pull request.
- **A stranger must get 401**: a package is public, and the storefront's image holds keys. Make it private in the package's settings on GitHub. The deploy image's package may start public at the first release.
- **The repository lacks secrets**: it names each one. Add them as [host/README.md](host/README.md) says.
- **ssh failed**: it never reached `release` on the server, or its connection dropped partway. With no line from the server above it, `SERVER_ADDRESS`, `SERVER_HOST_KEY` or `RELEASE_SSH_KEY` is wrong, or the server is away. With some, the server may still be switching, as below.
- **The run was cancelled, timed out, or lost its connection**: the switch runs on the server apart from the run, and goes on to its end, going back by itself when a container isn't healthy. Follow it there as `ops`: `ssh -t artisankatha sudo journalctl -t artisankatha-release -f`. The server runs one switch at a time: a re-run or the button waits for one that still runs, 15 minutes at most, and so does one started from the Mac.
- **The server doesn't run the commit**: the server's own lines above it say why, and whether anything changed.
  - _It lacks settings only you have_: set each with the command it gives ("Change a setting" above), then press the button with the release's tag.
  - _No whole backup_: the end of the backup's log says which provider refused it, and stays in the server's journal, since a run's log on GitHub is public: `ssh -t artisankatha sudo journalctl -t artisankatha-switch -e`. Put that right and re-run. To deploy an urgent fix without a backup, run the command its last line gives, from the Mac: `ssh -t artisankatha sudo bash /srv/artisankatha/production/switch.sh <the commit's whole SHA> no-backup`, then `node deploy/live.mjs`.
  - _An image isn't the one its release pushed_: nothing has changed, and the commit before runs on. Find out why before you deploy again.
  - _A container isn't healthy, so the server runs the commit before again_: the store is back on the release before, and the line gives the command that shows the container's log. When the commit before didn't come back healthy either, the store is down: `docker compose ps` names what isn't healthy.
  - _Caddy refuses the Caddyfile, the database's changes stopped, or the store's setup stopped_: the end of its log stays in the server's journal, since a run's log on GitHub is public: `ssh -t artisankatha sudo journalctl -t artisankatha-switch -e`. A list of settings there means the backend refuses a value: `settings.sh <NAME>` asks for it again.
  - _The database's changes stopped, and the log ends with `Failed to acquire lock for key "migration-scripts-running"`_: an earlier run was killed while it changed the database, and its lock stays for up to an hour. Once no deploy runs, free it as `deploy`, in the store's folder, then re-run: `docker compose exec -T redis redis-cli del medusa_lock:migration-scripts-running`.
  - _Admin is open, and the shop is not yet_: a first deploy, which waits for the warehouse ("The first deploy" above).
  - _release: give the commit's whole SHA…_: the server refused the words it was sent, before it did anything.
- **The live store fails a rule from outside**: a `FAIL` line says which. The server still runs the release, since the fault may be Cloudflare's. If the release is at fault, press the button with the release before.
- **GitHub didn't list or delete a package's versions**: the job that keeps each package's newest 30 releases needs the Admin role in that package ([host/README.md](host/README.md)). It runs last, and the release's tag and deploy don't wait for it.
- **The button refuses the tag**: it takes a release's tag alone, `vMAJOR.MINOR.PATCH`, annotated, on a commit of `main`, whose three images the registry still holds. When GitHub didn't answer, re-run.

## When something is wrong on the server

As `deploy`, in `/srv/artisankatha/production`:

- **A container isn't healthy**: `docker compose ps` names it, and `docker compose logs --tail 50 <name>` says why.
- **Redis doesn't start**, and its log ends with `Unrecoverable error`: its file on the disk is broken, as by a bad disk, and the shop stays down. Lay the file aside and start the store. What waited in Redis is gone, and the store's two jobs do it within about 15 minutes, as after `redis_emptied` above. Then find out what is wrong with the disk:

  ```sh
  docker compose stop redis
  docker compose run --rm -T --no-deps --entrypoint sh redis -c 'mv /data/appendonlydir "/data/broken-$(date +%F)"' </dev/null
  docker compose up -d --wait
  ```

- **The whole log**: as `ops`, `sudo journalctl -t artisankatha-production-backend-1 --since today`, the same for each container.
- **Start or stop the store**: as `ops`, `sudo systemctl start artisankatha-production`, or `stop`. Its data stays. Never `docker compose down -v`: it deletes the database.
