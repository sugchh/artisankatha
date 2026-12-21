#!/usr/bin/env bash
# bash setup.sh [<public key file>] [--release <public key file>]
# Takes the store's server from a fresh Ubuntu 26.04 to one the store can run on (ADR 0147). Run it
# again after any change in this folder: it installs every waiting update, then changes only the
# settings that differ. The first run is root's and takes the operator's public key; every later run
# is ops's, through sudo. Any run can take the public key GitHub logs in with as release, and a run
# without one keeps the key the server has (ADR 0153). README.md has the commands.
#
# Root's login and password logins stay open until ops has logged in with a key and run this script
# through sudo, which proves ops can do everything root could.
set -euo pipefail

step() { printf '\n== %s\n' "$1"; }
refuse() {
  echo "setup: $1" >&2
  exit 1
}

SSH_FILE=etc/ssh/sshd_config.d/10-artisankatha.conf
# shellcheck disable=SC1091
. /etc/os-release
[ "$ID $VERSION_ID" = "ubuntu 26.04" ] || refuse "this is $PRETTY_NAME, and the files here are for Ubuntu 26.04"
[ "$(id -u)" = 0 ] || refuse "run it as root, or as ops through sudo"
key="" release=""
while [ $# -gt 0 ]; do
  case "$1" in
  --release)
    [ -n "${2:-}" ] || refuse "--release takes release's ed25519 public key: give the file that ends in .pub"
    [ -z "$release" ] || refuse "give release one key: $release and $2 are two"
    release="$2"
    shift 2
    ;;
  -*) refuse "setup.sh takes ops's key file and --release <release's key file>, and no $1" ;;
  *)
    [ -z "$key" ] || refuse "give ops one key: $key and $1 are two"
    key="$1"
    shift
    ;;
  esac
done
# ed25519_key <user> <file>: the file holds the user's public key alone, on one line: its kind, then
# 68 characters of base64 whose first 25 say ssh-ed25519 again, then any name. On the server, what
# the key may do goes in front of it.
ed25519_key() {
  # shellcheck disable=SC2015 # Any of the three that fails refuses the key.
  [ -f "$2" ] && [ "$(grep -c '' "$2")" = 1 ] &&
    LC_ALL=C grep -qE '^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}( [^[:cntrl:]]*)?$' "$2" ||
    refuse "$1's key, $2, is not an ed25519 public key alone on one line: give the file that ends in .pub"
}
if [ -n "$key" ]; then
  ed25519_key ops "$key"
  [ ! -e "/$SSH_FILE" ] || refuse "ops's key is the only way in now, so this script won't replace it: README.md says how to change it"
  key="$(realpath "$key")"
elif [ ! -s /home/ops/.ssh/authorized_keys ]; then
  refuse "ops has no key yet: give your public key's file, bash setup.sh <key>.pub"
fi
if [ -n "$release" ]; then
  ed25519_key release "$release"
  release="$(realpath "$release")"
fi
cd "$(dirname "$0")"

# put <path> [<mode>]: copies a file of this folder to the same path under /, as root's, with mode 644
# or the one given. True when that changed the server. A caller's `if` or `||` turns set -e off in
# here, so a copy that fails stops the script itself.
put() {
  local mode="${2:-644}"
  if cmp -s "$1" "/$1" && [ "$(stat -c '%U %a' "/$1")" = "root $mode" ]; then return 1; fi
  install -D -m "$mode" -o root -g root "$1" "/$1" || refuse "could not write /$1"
  echo "/$1"
}

# apt with no question asked: it waits for another apt to finish, and keeps a settings file the
# server has changed.
packages() {
  DEBIAN_FRONTEND=noninteractive apt-get -qq -y -o DPkg::Lock::Timeout=300 -o Dpkg::Options::=--force-confold "$@" \
    >/dev/null || refuse "apt-get $1 failed: the reason is above, or in /var/log/apt/term.log"
}

step "Every update Ubuntu has (minutes the first time)"
packages update
packages full-upgrade

step "Docker and cloudflared, from their own repositories, and what a backup needs (a minute the first time)"
# needrestart restarts a service after an update replaces its program. cloudflared's package doesn't.
packages install ca-certificates curl ufw unattended-upgrades needrestart chrony age rclone
install -d -m 755 /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
curl -fsSL https://pkg.cloudflare.com/cloudflare-public-v2.gpg -o /etc/apt/keyrings/cloudflare.gpg
chmod 644 /etc/apt/keyrings/docker.asc /etc/apt/keyrings/cloudflare.gpg
put etc/apt/sources.list.d/docker.sources || true
put etc/apt/sources.list.d/cloudflared.sources || true
packages update
packages install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin cloudflared

step "The clock: India's time, from India's time servers"
timedatectl set-timezone Asia/Kolkata
if put etc/chrony/sources.d/artisankatha.sources; then systemctl try-restart chrony; fi

step "Updates: every night, with a restart at 04:30 when one needs it"
put etc/apt/apt.conf.d/52artisankatha || true
if put etc/systemd/system/apt-daily-upgrade.timer.d/artisankatha.conf; then
  systemctl daemon-reload
  systemctl restart apt-daily-upgrade.timer
fi

step "The log: 180 days, on disk"
if put etc/systemd/journald.conf.d/artisankatha.conf; then systemctl restart systemd-journald; fi

step "Users: ops, who logs in, deploy, who runs the store, and release, whose key only deploys a release"
id ops >/dev/null 2>&1 || useradd --create-home --shell /bin/bash --groups sudo ops
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash --groups docker deploy
# sshd runs a forced command through the user's own shell, so release has one. It has no password.
id release >/dev/null 2>&1 || useradd --create-home --shell /bin/sh release
if [ -n "$key" ]; then
  install -d -m 700 -o ops -g ops /home/ops/.ssh
  install -m 600 -o ops -g ops "$key" /home/ops/.ssh/authorized_keys
fi
if [ -n "$release" ]; then
  # restrict shuts every door a key can open, and command= runs release's program whatever was sent.
  # The line goes through a file of its own: Ubuntu 26.04's install can't replace a file from a pipe.
  line="$(mktemp)"
  trap 'rm -f "$line"' EXIT
  printf '%s %s\n' 'restrict,command="/usr/local/sbin/artisankatha-release"' "$(cat "$release")" >"$line"
  install -d -m 700 -o release -g release /home/release/.ssh
  install -m 600 -o release -g release "$line" /home/release/.ssh/authorized_keys
fi
install -d -m 755 /srv/artisankatha
install -d -m 750 -o deploy -g deploy /srv/artisankatha/production

step "release's program, the one thing its key can run, and its one line of sudo"
# Both are root's, so no deploy can change what release's key does (ADR 0153).
put usr/local/sbin/artisankatha-release 755 || true
# A sudo file that sudo refuses stops every sudo, ops's too, and root can't log in over SSH.
visudo -c -f etc/sudoers.d/artisankatha-release || refuse "visudo refuses etc/sudoers.d/artisankatha-release, so the server keeps the sudo it has"
put etc/sudoers.d/artisankatha-release 440 || true

step "The store's service and its nightly backup, which the first deploy turns on"
put etc/systemd/system/artisankatha-production.service || true
put etc/systemd/system/artisankatha-backup.service || true
put etc/systemd/system/artisankatha-backup.timer || true
systemctl daemon-reload
systemctl try-restart artisankatha-backup.timer

step "The firewall: SSH in, everything out"
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw --force enable

step "The Tunnel's settings"
if put etc/cloudflared/config.yml && systemctl is-active --quiet cloudflared; then
  systemctl restart cloudflared
fi

step "SSH: keys only, only ops and release"
if [ "${SUDO_USER:-}" = ops ] && [ -n "$(journalctl -q -n 1 -g '^Accepted publickey for ops ')" ]; then
  # Tried by itself first: a bad line leaves the server's own file, and its closed doors, as they are.
  sshd -t -f "$SSH_FILE" || refuse "sshd refuses the new settings, so the server keeps the old ones"
  put etc/ssh/sshd_config.d/10-artisankatha.conf || true
  sshd -t || refuse "sshd refuses its settings: put them right before anything restarts it"
  systemctl reload ssh
else
  echo "Left as it was. To close root's login, give ops a password (passwd ops), log in as ops with"
  echo "your key, and run this script again through sudo."
fi

step "Done"
if [ -e /run/reboot-required ]; then echo "An update waits for a restart: sudo reboot, or 04:30"; fi
