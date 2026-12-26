---
status: accepted
---

# Every night and before every deploy, an encrypted dump goes to two providers that the server cannot take it back from

Slice 88 in round 4: lesson 134. The store is live, and its database had one copy beside itself: the host's weekly one of the whole server. The owner types every piece in by hand, so losing the database would lose all of that work, and once ordering opens it would lose orders and tax invoices. The old store dumped its database every six hours to one locked bucket at Cloudflare (its ADRs 0035 and 0127). It kept every copy in one account. Its first 53 dumps, nine days of them, were encrypted to a key that nobody could find any more, and only a rehearsal of a restore showed it (its ADR 0207).

The owner chose on 5 December 2026 to have dumps with two providers, then archiving of Postgres's write-ahead log (slice 89), then restores tested on a schedule (slice 90). This is the first of the three.

## What a backup is

- `deploy/backup/backup.sh` makes one: a `pg_dump` in Postgres's custom format, encrypted with `age`, put in Cloudflare R2 and in Amazon S3 in Mumbai. It then copies the photographs that Mumbai doesn't have yet. The two providers are two companies, two accounts and two logins.
- It runs every night at 02:30 from a systemd timer, before the updates at 03:00 and the restart they may need at 04:30. `switch.sh` runs it before each commit that comes from the Mac, ahead of the migrations, and stops the deploy when it fails.
- Going back to a commit the server has run takes no dump, so a store with a broken database can still go back.
- One provider's failure never keeps the dump from the other, but a backup counts as done only when everything is copied. Only then does the script note the dump's name and call HetrixTools. A call that fails stops nothing, since its absence is the alarm. HetrixTools emails the operator when a night passes without a call, so a server that is off, a full disk and a refused key all raise the same alarm: silence.

## What a thief with the server could not do

- **Read an old dump.** The server holds two public keys (`deploy/backup/keys.txt`), and a dump opens with either private half. The private halves are in two password managers, from two companies, so losing one account can't take both. The owner holds both until there is a second person for one. Nothing on the server can open what it has sent.
- **Delete or change one.** R2's lock rules refuse an overwrite and a delete, whoever asks, for 30 days. In Mumbai, the server's key may add a file and list the names. It may not read, delete or change the lock, and Object Lock in compliance mode refuses everyone else too, the account's owner and AWS included. 30 days is the most the template allows, since a longer lock set by mistake could not be put right.
- **Delete the photographs' copy.** The same key can't, and a new file under an old name becomes a new version with the old one kept.

Each of these was tried with the real services from development accounts. R2 answered 409 to an overwrite and a delete, and 403 to every change of the bucket's rules. S3 answered 403 to a read, a delete and a look at the lock.

A thief can still **add** files, for as long as the keys work. Encryption doesn't say who made a dump, since the public keys are public. So after a theft a dump is chosen by the provider's upload time, not by its name (`deploy/README.md`), and the server decides by its own note whether the month has its dump, not by what lies at the provider.

## How long a dump stays

- A dump goes within two days of the end of its 30-day lock, with both providers.
- The month's first is kept a second time, under `monthly/`, for eight years, for tax records. The law's own period is for the CA to confirm before ordering opens (lesson 154), and both numbers can change then. R2 locks these for the eight years, and the owner can lift that rule. In Mumbai the lock is 30 days. After that the server's key still can't delete one. It can put another file over it, and the older version then stays for a year, which is the time to notice. R2's copy is untouched by any of it.
- The photographs' copy has no end. A photograph deleted in Admin stays in Mumbai until the owner deletes it there. They are public pictures, so they go unencrypted, and only they go, by the endings of their names. What Admin exports stays on the backend for an hour, and is in no backup (ADR 0214).

## How it runs

- On the server itself and not in a container: Ubuntu's own `age` and `rclone`, installed by `setup.sh` and updated with the rest, and the `pg_dump` inside the running Postgres container, which is always the right version. A container of its own, as the old store had, would be a third image to build, push and update.
- The keys are `age`'s classic kind (`age-keygen -pq=false`). Homebrew's newer `age` makes a post-quantum kind by default, which Ubuntu 26.04's `age` 1.2.1 refuses as a recipient. When the server's `age` knows it, a new pair can be that kind.
- The plain dump is never a file. It goes from Postgres through `age`, and the disk gets what `age` wrote.
- `rclone` doesn't read a file back after it uploads it (`RCLONE_S3_NO_HEAD`). Mumbai's key isn't allowed to, and R2 answers 501 to the way Ubuntu's version asks. Each upload carries its checksum, and the provider refuses a file that doesn't match.
- Mumbai's bucket and user come from a file in the repo, `deploy/backup/aws.yml`, which CloudFormation reads. The development account and production get the same thing, and a change to the policy is a reviewed commit. R2's rules are set in its dashboard, and `deploy/README.md` lists them.

## Getting it back

- `deploy/backup/open.sh` opens one dump on the Mac and says what it holds. It restores into a Postgres in memory, off the network, and leaves nothing. This is the test that a backup is one, and the operator runs it every month until slice 90 runs one on the server each week.
- `deploy/backup/restore.sh` puts an opened dump in the place of the store's database. The private key never goes to the server: the Mac opens the dump, and the server gets it opened, as it holds the same data itself. The dump goes into a second database while the store runs. The operator reads what each holds and types `restore`, and the two change names. The old one stays until the operator deletes it, and `restore.sh back` brings it back. A second restore is refused while it is there, since after one that stopped halfway it is the only copy of the newest work. An opened dump holds every customer's details, so the script deletes its copies from the server however it ends.
- A restore on a new server works the same way after the first deploy has opened Admin. The storefront's publishable key comes from the restored database, so the script writes it into the `.env`.

## Not here yet

- **Both keys offline.** The owner chose two password managers on 20 December 2026, for now. Whoever opened the one that also holds the providers' logins could fetch a dump and read it, and whoever lost the way into both would lose every dump. A key on a pen drive or on paper closes both, before ordering opens.
- **A day's work can still be lost.** Everything since the last dump goes with the database until the write-ahead log is archived too (slice 89).
- **Order and invoice numbers after a restore.** Orders made since the dump are gone while their emails and payments are not, so their numbers would be given out twice. Before ordering opens, the runbook needs the steps that move the numbers on (lesson 154).
- **An account closed at the shopper's request stays in the dumps** until they end (lesson 145 says so on the privacy page).
