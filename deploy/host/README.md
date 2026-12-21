# The server

One Ubuntu 26.04 server runs the store (ADR 0147). This folder sets it up: `etc/` holds its settings, each file at the path it has on the server, `setup.sh` puts them there with everything else the store needs, and `check.sh` says whether the server still is as this folder has it. `check.sh` changes nothing, so run it at any time. `setup.sh` is safe to run again, but it installs every waiting update first, and one to Docker stops the store for about a minute.

The owner's Mac logs in as `ops`, with the owner's key, and `sudo` asks for its password. An agent on the Mac runs this guide's commands when the owner asks (ADR 0156). The owner types every password, token and key they ask for, and does the steps in a web page: the host's panel, Cloudflare's dashboard and GitHub's settings. `deploy` runs the store, in `/srv/artisankatha/production`. No key logs in as `deploy`, since whoever can use Docker can do anything on the server. Root can't log in over SSH. GitHub logs in as `release`, with a key that runs one program and nothing else: `/usr/local/sbin/artisankatha-release`, from `usr/` here, which takes a commit and its three images' digests and deploys that release (ADR 0153).

## After a change in this folder

From the repo's root, on your Mac:

```sh
scp -r deploy/host artisankatha:
ssh -t artisankatha sudo bash host/setup.sh
ssh -t artisankatha sudo bash host/check.sh
```

A file you delete here stays on the server: delete it there too. No deploy changes these files, so a change to `release`'s program or its line of `sudo` reaches the server only this way. A run without `--release` keeps the key `release` has.

## A new server

The server's address is in no file of this repo. Name it once in `~/.ssh/config` on your Mac:

```
Host artisankatha
  HostName <the server's address>
  User ops
  IdentityFile ~/.ssh/<your key>
  IdentitiesOnly yes
  AddKeysToAgent yes
  UseKeychain yes
```

1. In the host's panel, install Ubuntu 26.04 with your public key for root, and turn on a firewall that lets in TCP port 22 and nothing else. In the panel's terminal, `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` prints the fingerprint your first `ssh` must show.

2. Set the server up as root, the one time root logs in, then give `ops` the password `sudo` will ask for:

   ```sh
   scp -r deploy/host ~/.ssh/<your key>.pub root@artisankatha:
   ssh root@artisankatha bash host/setup.sh <your key>.pub
   ssh -t root@artisankatha passwd ops
   ```

3. Run the three commands of "After a change in this folder". That run comes from `ops`, so it closes root's login and password logins. `check.sh` still fails the rules of the registry's sign-in, of the Tunnel and of `release`'s key, which steps 4 to 6 put right, and the rules under "The store", which wait for the first deploy.

4. Make the Tunnel. On the server, after `sudo -i`:

   ```sh
   cloudflared tunnel login
   cloudflared tunnel create --credentials-file /etc/cloudflared/artisankatha-production.json artisankatha-production
   for h in artisankatha.com www.artisankatha.com api.artisankatha.com admin.artisankatha.com; do
     cloudflared tunnel route dns --overwrite-dns artisankatha-production "$h"
   done
   cloudflared service install --no-update-service
   rm -r /root/.cloudflared
   ```

   If `create` says the name already exists, it is the Tunnel of a server that is gone. Delete it with `cloudflared tunnel delete artisankatha-production`, then start again from `create`.

   `login` leaves a certificate that can change every Tunnel of the account, and the Tunnel runs without it. Removing the file doesn't end it: in Cloudflare's dashboard, under My Profile > API Tokens, delete the Cloudflare Tunnel API token it made, and any older one.

5. Let `deploy` pull the store's images, with a classic GitHub token that has `read:packages` and nothing else. Give it an expiry, and put the date in your calendar:

   ```sh
   ssh -t artisankatha sudo -iu deploy docker login ghcr.io -u sugchh
   ```

6. Give GitHub its way in, as below. A new server has a new address and host key, and gets a new key for `release` too.

7. Restart the server, then run `check.sh`: every rule says ok but the ones under "The store", which wait for the first deploy ([../README.md](../README.md)).

## GitHub's way in

GitHub deploys a release by logging in as `release`, with a key that only the release's run holds. The repository holds three secrets for it, and nothing of the store's.

1. Make `release`'s key on your Mac. GitHub can't type a passphrase, so it has none:

   ```sh
   ssh-keygen -t ed25519 -N '' -C release -f ~/.ssh/artisankatha-release
   ```

2. Give the server its public half, then check the server:

   ```sh
   scp -r deploy/host ~/.ssh/artisankatha-release.pub artisankatha:
   ssh -t artisankatha sudo bash host/setup.sh --release artisankatha-release.pub
   ssh -t artisankatha sudo bash host/check.sh
   ```

   The four rules for `release` say ok, and "SSH lets in ops and release alone".

3. Read the server's host keys on the server itself, as `ops`, through the login whose fingerprint you checked in step 1 of "A new server". Never take them from `ssh-keyscan`, which believes whatever machine answers:

   ```sh
   ssh artisankatha 'cat /etc/ssh/ssh_host_*_key.pub'
   ```

4. On GitHub, under the repository's Settings › Secrets and variables › Actions, add three repository secrets:
   - `RELEASE_SSH_KEY`: the whole of the file `~/.ssh/artisankatha-release`, its first and last lines too.
   - `SERVER_ADDRESS`: the server's address, the `HostName` in your `~/.ssh/config`. SSH reaches it on port 22.
   - `SERVER_HOST_KEY`: the lines step 3 printed, as they are, with no address in front.

   Then delete the private half from your Mac: `rm ~/.ssh/artisankatha-release`.

5. Give the repository the store's packages. On GitHub, in the settings of each package, `artisankatha-backend`, `artisankatha-storefront` and `artisankatha-deploy`, under Manage Actions access, add this repository with the Admin role: the release pushes each image, and deletes the ones past the newest 30 releases. Without it, the first push gets a 403. Keep each package private. The deploy image's package appears with the first release, and may start public: the run then stops before the tag, and says so. Make it private, give it the repository, and re-run the run's failed jobs.

6. Under the repository's Settings › Actions › General, turn on "Require actions to be pinned to a full-length commit SHA".

Once a second release from GitHub has gone from merge to `All good` with no help, revoke the token your Mac pushed images with, the one that may write packages, under your GitHub account's Settings › Developer settings. Then `docker logout ghcr.io` on your Mac, which builds its own images and pulls none of the store's. Until then, keep it, in case the first releases fail.

## A new key for ops

Add the new public key as a second line of `/home/ops/.ssh/authorized_keys`, log in with it, then delete the old line. `setup.sh` takes a key only while root can still log in, so it never replaces the one way in.

## A new key for release

Make a new pair as in step 1 of "GitHub's way in", and give the server its public half as in step 2: `setup.sh --release` puts it in the old one's place. Then put its private half into `RELEASE_SSH_KEY`, and delete it from your Mac.

## When something is wrong

- **Cloudflare's error 1033**: no Tunnel is connected. `sudo systemctl status cloudflared`, then `sudo journalctl -u cloudflared -n 50`.
- **Cloudflare's error 502**: the Tunnel is connected, and the store isn't running, or is starting. `sudo systemctl status artisankatha-production`, then `sudo docker ps`.
- **A pull is refused**: the token has expired. Make a new one and repeat step 5.
- **You can't log in**: use the host's panel. Hostinger's has an emergency mode, which starts the server from another system with its disk attached.
- **The logs**: `sudo journalctl -t artisankatha-production-backend-1 --since today`, the same for each container.
