# The server

One Ubuntu 26.04 server runs the store (ADR 0147). This folder sets it up: `etc/` holds its settings, each file at the path it has on the server, `setup.sh` puts them there with everything else the store needs, and `check.sh` says whether the server still is as this folder has it. `check.sh` changes nothing, so run it at any time. `setup.sh` is safe to run again, but it installs every waiting update first, and one to Docker stops the store for about a minute.

You log in as `ops`, with your key, and `sudo` asks for its password. `deploy` runs the store, in `/srv/artisankatha/production`. No key logs in as `deploy`, since whoever can use Docker can do anything on the server. Root can't log in over SSH.

## After a change in this folder

From the repo's root, on your Mac:

```sh
scp -r deploy/host artisankatha:
ssh -t artisankatha sudo bash host/setup.sh
ssh -t artisankatha sudo bash host/check.sh
```

A file you delete here stays on the server: delete it there too.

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

3. Run the three commands of "After a change in this folder". That run comes from `ops`, so it closes root's login and password logins. `check.sh` still fails the rules of the registry's sign-in and of the Tunnel, which steps 4 and 5 put right, and the rules under "The store", which wait for the first deploy.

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

6. Restart the server, then run `check.sh`: every rule says ok but the ones under "The store", which wait for the first deploy ([../README.md](../README.md)).

## A new key for ops

Add the new public key as a second line of `/home/ops/.ssh/authorized_keys`, log in with it, then delete the old line. `setup.sh` takes a key only while root can still log in, so it never replaces the one way in.

## When something is wrong

- **Cloudflare's error 1033**: no Tunnel is connected. `sudo systemctl status cloudflared`, then `sudo journalctl -u cloudflared -n 50`.
- **Cloudflare's error 502**: the Tunnel is connected, and the store isn't running, or is starting. `sudo systemctl status artisankatha-production`, then `sudo docker ps`.
- **A pull is refused**: the token has expired. Make a new one and repeat step 5.
- **You can't log in**: use the host's panel. Hostinger's has an emergency mode, which starts the server from another system with its disk attached.
- **The logs**: `sudo journalctl -t artisankatha-production-backend-1 --since today`, the same for each container.
