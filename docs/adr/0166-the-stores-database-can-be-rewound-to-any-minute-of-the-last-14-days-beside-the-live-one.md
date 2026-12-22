---
status: accepted
---

# The store's database can be rewound to any minute of the last 14 days, beside the live one

Slice 89 in round 4. A dump leaves the server once a night (ADR 0149), so a server that dies in the evening takes a day of orders with it. Postgres writes down every change before it makes it. Sent away once a minute, those changes bring the loss to about a minute, and they let a copy of the database be built as it was at any minute.

The owner chose what follows on 22 December 2026, in two rounds of questions. It has to be live before ordering opens. Nothing is built yet.

## What leaves the server

- **A change file, every minute.** Postgres closes the file it is writing its changes to at least once a minute (`archive_timeout`) and hands it over (`archive_command`). It is compressed, encrypted with `age` to the two public keys of `deploy/backup/keys.txt`, and sent to Cloudflare R2 and Amazon S3 in Mumbai: one encrypted file, the same in both.
- **A full copy, every night**, before the nightly backup at 02:30: Postgres's own files, from `pg_basebackup`, sent the same way. A rewind starts from the last full copy before its minute and replays the change files after it. The owner first asked for one a week. At the trial's speed a week of changes takes up to 16 minutes to replay and a day about 2, and a full copy is 5 MB.
- **A marker, every minute**: the time, written into a small database of its own beside the store's. Postgres can only stop a replay at a change that comes after the minute it was given, so a rewind into a quiet hour would fail without one (below). It also means that a change file is due every minute, so one that doesn't come is a fault and never a quiet store.
- Each database that Postgres sets up gets a folder of its own at the providers, named by Postgres's own identifier for it. A new server's file names start again from the first, and R2 refuses to overwrite one.
- The nightly dumps, their buckets and their keys stay exactly as they are. These files get a bucket of their own at each provider, with its own lock and its own key.

It runs on the server itself, as the nightly backup does, with the `age` and `rclone` that are there already. Postgres's image stays the official one. No dependency is added.

## When a provider is away

- A file waits on the server until both providers have it, compressed, so a provider's bad hour loses nothing.
- What waits may take 10 GB. The server's disk is 96 GB, with 89 free, and at the trial's sizes that is about six months.
- At the limit the store stays open. New files are no longer kept for the provider that is away, while the other still gets them. That leaves a gap, and nobody can rewind into it from that provider. When the provider answers, it gets what waited, then a new full copy at once.
- Postgres itself never waits for a provider. It hands a file to a folder on the same disk, and at the limit it is told that all is well. Left to wait inside Postgres, the files would be uncompressed, up to 23 GB a day, and a full disk stops Postgres.

## What a thief with the server could not do

As with the dumps (ADR 0149):

- **Read what was sent.** The server holds the two public keys. The operator holds the private ones, the same two that open a dump.
- **Delete or change it.** Files are locked for 15 days at both providers and go soon after. Fourteen days of rewinding need the full copy before the oldest minute, which is up to a day older. In Mumbai the lock is Object Lock in compliance mode, which nobody can lift, and the server's key may only add files and list names. At R2 the lock rule refuses an overwrite and a delete. The operator's own sign-in can lift that rule, and the server's token can't.
- A thief can still add files, so after a theft the operator trusts only what the providers received before it.

## How the operator hears

- HetrixTools has one monitor for each provider. The server calls a provider's monitor only when a new change file has arrived there, no gap is open, and the newest full copy there is less than 26 hours old.
- After 15 minutes with no call, HetrixTools emails the operator, and the monitor's name says which provider. A restart of the server and a release are shorter than that. As with the nightly backup, silence is the alarm, so a dead server raises it too.

## Rewinding

- One command on the operator's Mac takes a time in India's time, such as `"yesterday 15:16"`. It says which minute it understood before it starts.
- The Mac fetches the files with a read-only key for each provider, which the operator types once into the Mac's Keychain. It uses one provider, and the other when that one fails. Those keys work when the server is gone, and what they fetch is encrypted.
- The operator pastes one of the two private keys, hidden. It is saved nowhere, and it never goes to the server. The Mac opens the files and sends them to the server opened, as a restore does today.
- The server builds the **rewound copy**: a second Postgres, from the same image, with no network and 1 GB of memory. The live store isn't touched. The files' own checksums are checked before the replay.
- The command then lists what differs between the live store and the copy: pieces, orders and customers. The operator or an agent can ask the copy more, as a user of Postgres's that can only read.
- No backend ever runs on the copy. It would run the store's jobs, and send real emails and refunds.
- The copy holds customers' details. It goes when the operator says so, and by itself after 24 hours. There is one at a time.

## Making a copy live

- A step of its own, which only the operator starts. The copy's database goes through `restore.sh`: it is loaded beside the live one, both are described, the operator types `restore`, and `back` undoes it.
- It replaces the whole store, so every order placed after that minute leaves the live store. It is for a disaster. Medusa marks a deleted piece as deleted and keeps its rows, so one piece lost by mistake is put back alone.
- The live Postgres stays the same one, so its change files go on, and the minutes before and after can both still be rewound to.

## Keeping it proven

- The development version has a bucket at each provider in the owner's development accounts, with keys of its own and a lock of one day. It runs against the Mac's store, as the nightly backup's does. Every step passes there first.
- It is done when, on the live store, a draft piece made for it is deleted, a copy rewound to the minute before holds it, and both monitors have emailed after the sending was stopped for about 20 minutes.
- Once a month the operator rewinds to "yesterday 15:16", on the day a dump is opened. A test that runs by itself each week stays slice 90's.

## Tried first

On the owner's Mac on 22 December 2026, with Postgres 16.16 from the production image and a copy of the development database (22 MB, 74 pieces). Nothing was sent to a provider.

| What                                                     | Result                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------- |
| A full copy                                              | 1.8 seconds, 5.2 MB compressed                                          |
| 205 change files, 16 MB each before compression          | 37 KB each on average, so about 53 MB for a day                         |
| Handing those over, compressed                           | About 0.1 second each                                                   |
| A piece deleted, a copy rewound to the second before     | The copy had the piece, after 19 seconds and 205 files                  |
| `yesterday 15:16`, read by Postgres in India's time      | Understood                                                              |
| A rewind to a minute with no change after it             | Refused: "recovery ended before configured recovery target was reached" |
| The same with a marker after it, from encrypted files    | The copy opened, with the piece                                         |
| The copy's dump loaded beside the live database          | Loaded, with the piece                                                  |
| 25 change files that nobody takes, waiting in Postgres   | All 25 waited, 400 MB                                                   |
| 25 change files with a folder that is at its small limit | None waited inside Postgres, which took every write                     |

Not tried yet, and the build's to show: sending to the two providers, and the shortest wait HetrixTools allows, which its pages don't say. If it can't be 15 minutes, the owner chooses again.

## Considered options

- **pgBackRest**, the owner's first choice, and the most proven. Its maintainer stopped in April 2026, sponsors brought it back in May, and 2.60.2 came out on 21 December. It locks and opens with one passphrase, which the server must hold, so a thief there could read every copy. The key its guide gives it may read and delete. It runs inside Postgres's container, which would need an image of our own, and its waiting files stay uncompressed.
- **WAL-G**. It can encrypt with a public key alone, as this does. Its builds are for Ubuntu while Postgres's image is Alpine, and its documents name no limit on what waits. It wasn't tried.
- **Barman**. Its cloud tools leave the encryption to Amazon, by an older manual and a post on its list of July 2025; its newest version wasn't checked. Its own encryption needs a Barman server.
- **Amazon alone**, as first asked. Sending the same file to R2 as well costs one more upload, and one lost account then loses nothing.
- **A full copy a week.** Rejected: above.
- **The copy on the Mac.** Postgres's files open only on the same kind of processor, and the server's isn't the Mac's.
- **Admin on the copy.** Rejected: above.

The price of our own scripts is that they are ours to keep right. Postgres does the backup and the replay. The scripts encrypt, send, fetch and start it, and the monthly rewind is what shows they still work.

## Consequences

- A server that dies loses what hadn't left yet: about a minute, and more if both providers were away.
- Nobody can rewind to before the first full copy, so the 14 days fill up as they pass.
- About 45,000 uploads a month go to each provider. R2's free million covers them, and about 1 GB of files fits its free 10 GB beside the rest. Amazon's price is for the build to confirm.
- A stolen key can fill the buckets, as with the dumps (Issue 319, item 8).
- An account closed at the shopper's request stays in these files until they go, sooner than in the dumps.
- Redis isn't in a copy, and photographs aren't either. The nightly backup copies the photographs.
- Making a copy live gives out order and invoice numbers again, as a restore does. The guide's steps for that are still to come (Issue 319, item 3).
- Moving Postgres to a new major version starts a new folder and a new full copy.
- Once it is live, ADR 0149's line "A day's work can still be lost" no longer holds.
