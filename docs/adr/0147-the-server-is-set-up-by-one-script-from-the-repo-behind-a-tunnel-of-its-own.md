---
status: accepted
---

# The server is set up by one script from the repo, behind a Tunnel of its own

Slices 85 and 86 in round 4, brought forward for the launch: lesson 132. The store's images and its Compose project are ready (ADR 0146), and they need a server: the old store's, a VPS in Mumbai with two cores and 8 GB of memory, reinstalled on 20 December 2026 with Ubuntu 26.04 LTS. The old store set its server up by hand from a runbook (its ADRs 0125, 0126 and 0180). This store's setup is in the repo, so a new server is the same server, and a change to it is a reviewed commit.

## A folder that is the server's settings

- `deploy/host/etc` holds each settings file at the path it has on the server. `deploy/host/setup.sh` puts every one in place, installs the packages, makes the users and turns the firewall on. It runs again after any change: it installs every waiting update, then changes only the settings that differ.
- `deploy/host/check.sh` reads the server and says ok or FAIL for each rule, compares every file of `etc` with the server's, and changes nothing. It is the setup's test: it fails on a fresh server, and it finds a setting someone changed by hand.
- `deploy/host.test.mjs` runs in `npm test` and holds the files to each other: the Tunnel's hostnames and port to `compose.prod.yml`'s, the check of Access's token to Admin, the files of `etc` to the ones `setup.sh` puts in place, and no address or key in the folder. No check on GitHub runs the two scripts: they need a whole server, with systemd.
- The server's address is in no file. The operator's Mac names it, in `~/.ssh/config`, as `artisankatha`. The repository is public until the launch (ADR 0146), and nobody else needs the address of a server behind a Tunnel.

## Who gets in

- The owner chose on 20 December 2026: `ops` logs in, with the operator's key, and `sudo` asks for a password, so a stolen key alone doesn't give root. `deploy` runs the store and is in the `docker` group, which is as good as root, so no key logs in as `deploy` and it has no `sudo`. The release workflow (slice 83) brings a key of its own if it needs one.
- SSH takes keys only, never root, and only `ops`. `setup.sh` puts that file in place only when it runs through `ops`'s own `sudo` and the log shows `ops` logged in with a key. Closing root any earlier could lock the operator out; the way back in would be the host's rescue system. It tries the file before it replaces the server's, so a bad line never opens what was closed, and it won't replace `ops`'s key once that key is the only way in.
- The firewall lets in SSH alone, twice: the host's, in front of the server, and `ufw` on it. Docker writes its own firewall rules ahead of `ufw`'s, so `ufw` alone would not cover a port a container publishes to every address. The Compose project publishes one port, on 127.0.0.1 (ADR 0146), and `check.sh` fails if any TCP port but SSH's, or any container's port, is open beyond it. Docker is 28 or later: an earlier one let a neighbour on the same network reach a port published on 127.0.0.1.

## Updates, restarts, the clock and the log

- Updates install themselves between 03:00 and 03:30: Ubuntu's security updates, and Docker's and cloudflared's from their own repositories. An update to Docker restarts the containers, and the store is down for about a minute. Docker's live restore would keep them running, and it is not used: Docker supports it across patch releases only, and an update here may be a larger one.
- The owner chose on 20 December 2026 that the server restarts itself, at 04:30 India time, only when an update needs it, such as a new kernel. Ubuntu installs updates between 06:00 and 07:00, which would leave that restart to the next night, so the updates come before it.
- `needrestart` restarts a service after an update replaces its program. cloudflared's package doesn't, so without it an updated cloudflared would go on running the old program. cloudflared's own updater stays off (`--no-update-service`): it refuses to update a program that apt installed.
- The clock is India's, and follows the National Informatics Centre's and the National Physical Laboratory's time servers, which CERT-In's directions of 28 April 2022 ask for. Ubuntu's servers, whose answers are signed, stay beside them, and chrony drops a server that disagrees with those.
- Every container's log goes to the server's journal (ADR 0146), which keeps at least 180 days on disk, as the same directions ask, and 8 GB at most. journald deletes whole files, each by the age of its first line, so a file holds a week and goes at 190 days.

## The Tunnel

- The server opens no web port. cloudflared, on the server, opens the connection to Cloudflare, and every request for the four hostnames comes back through it to Caddy on 127.0.0.1:8080. Any other hostname gets 404 from cloudflared.
- The owner chose on 20 December 2026 a new Tunnel, `artisankatha-production`, over the old store's: a backup of the old server may still hold the old Tunnel's key. The four hostnames move to the new one, and the old one is deleted, which ends its key.
- It is locally managed: its rules are `etc/cloudflared/config.yml`, reviewed here, where a Tunnel managed in Cloudflare's dashboard keeps them there. Its key is a file only root reads. The certificate `cloudflared tunnel login` leaves can change every Tunnel of the account and holds a token that works for years, so once the Tunnel is made the file goes from the server, and its token from Cloudflare's dashboard.
- Cloudflare Access, as the old store had it, asks for a sign-in before any request for Admin reaches the Tunnel. cloudflared checks Access's token again (`originRequest.access`, in Admin's own rule: cloudflared ignores it at the top of the file), so a request that reaches the Tunnel another way gets 403 there, before Medusa's own sign-in. The team's name and the application's tag are in the file: Access shows both in the address of its sign-in page.

## The images

- `deploy` logs in to GitHub's registry with a classic token of its own that may only read packages: the registry takes no other kind, and the token that writes them stays on the Mac. Docker keeps it unencrypted in `deploy`'s home, readable by `deploy` alone.
