#!/usr/bin/env bash
# sudo bash check.sh
# Reads the server and says, rule by rule, whether it is as this folder sets it up (ADR 0147). It
# changes nothing, prints no secret, and exits 1 if a rule fails.
#
# No pipefail: grep -q stops reading at its first match, and pipefail would count the program it cut
# off as a failure. A program that fails prints nothing to match.
set -u
cd "$(dirname "$0")" || exit 1
[ "$(id -u)" = 0 ] || {
  echo "check: run it as root, or as ops through sudo" >&2
  exit 1
}

failed=0
# rule <what must hold> <command…>: the rule holds when the command succeeds.
rule() {
  local says="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    echo "ok    $says"
  else
    echo "FAIL  $says"
    failed=$((failed + 1))
  fi
}

# The files of etc that the server has differently, or not at all. Finder leaves a .DS_Store in a
# folder you open on the Mac, and scp brings it along: it is no setting.
different=""
while read -r file; do
  cmp -s "$file" "/$file" || different+=" /$file"
done < <(find etc -type f ! -name .DS_Store | sort)
same_files() { [ -d etc ] && [ -z "$different" ]; }

updates() {
  local config line
  config="$(apt-config dump)"
  for line in 'APT::Periodic::Update-Package-Lists "1";' 'APT::Periodic::Unattended-Upgrade "1";' \
    'Unattended-Upgrade::Automatic-Reboot "true";' 'Unattended-Upgrade::Automatic-Reboot-Time "04:30";'; do
    grep -qxF "$line" <<<"$config" || return 1
  done
  ! grep -qx 'APT::Periodic::Enable "0";' <<<"$config" && command -v needrestart &&
    systemctl is-enabled apt-daily.timer apt-daily-upgrade.timer
}
clock() { [ "$(timedatectl show -p Timezone -p NTPSynchronized --value | paste -sd' ' -)" = "Asia/Kolkata yes" ]; }

# sshd_says <setting…>: each is all that sshd says of its keyword, for a login as ops.
sshd_says() {
  local config setting
  config="$(sshd -T -C user=ops)"
  for setting; do
    [ "$(grep "^${setting%% *} " <<<"$config")" = "$setting" ] || return 1
  done
}
# ssh_lets_in <user…>: sshd lets in these users and nobody else, whichever of its files names them.
ssh_lets_in() {
  [ "$(sshd -T -C user=ops | awk '$1 == "allowusers" { for (i = 2; i <= NF; i++) print $i }' | sort | paste -sd' ' -)" = "$*" ]
}
in_group() { id -nG "$1" | tr ' ' '\n' | grep -qx "$2"; }
ops_by_password() { in_group ops sudo && ! in_group ops docker && ! sudo -l -U ops | grep NOPASSWD; }
deploy_only_docker() { in_group deploy docker && ! in_group deploy sudo; }
# release's one key, the one file of its .ssh, runs release's program whatever it is sent (ADR 0153).
release_key() {
  [ "$(ls -A /home/release/.ssh)" = authorized_keys ] &&
    [ "$(grep -c '' /home/release/.ssh/authorized_keys)" = 1 ] &&
    grep -q '^restrict,command="/usr/local/sbin/artisankatha-release" ssh-ed25519 ' /home/release/.ssh/authorized_keys
}
release_program() {
  [ "$(stat -c '%U %a' /usr/local/sbin/artisankatha-release)" = "root 755" ] &&
    cmp -s usr/local/sbin/artisankatha-release /usr/local/sbin/artisankatha-release
}
# sudo -l lists every line that lets release run something, whichever file holds it.
release_sudo() {
  [ "$(LC_ALL=C sudo -l -U release | awk 'listed { sub(/^[ \t]+/, ""); print } /may run the following commands/ { listed = 1 }')" = \
    "(root) NOPASSWD: /usr/local/sbin/artisankatha-release" ]
}
release_alone() { [ "$(id -nG release)" = release ]; }
firewall() {
  ufw status verbose | grep -q '^Default: deny (incoming), allow (outgoing)' &&
    [ "$(ufw status | awk '/ALLOW|LIMIT/ { print $1 }' | sort -u)" = 22/tcp ]
}
only_ssh_listens() {
  [ "$(ss -Htln | awk '{ print $4 }' | grep -vE '^(127\.|\[::1\])' | sed 's/.*://' | sort -u)" = 22 ]
}
# Docker's own rules let a port past ufw, TCP or UDP, unless it is published on 127.0.0.1.
containers_closed() { ! docker ps --format '{{.Ports}}' | tr ',' '\n' | grep -- '->' | grep -v '^ *127\.'; }

docker_ready() {
  local version
  version="$(docker version --format '{{.Server.Version}}')"
  [ "${version%%.*}" -ge 28 ] && docker compose version && systemctl is-enabled docker
}
store_folder() { [ "$(stat -c '%U %a' /srv/artisankatha/production)" = "deploy 750" ]; }
registry() {
  [ "$(stat -c '%U %a' /home/deploy/.docker/config.json)" = "deploy 600" ] &&
    grep -q '"ghcr.io"' /home/deploy/.docker/config.json
}
settings_private() { [ "$(stat -c '%U %a' /srv/artisankatha/production/.env)" = "deploy 600" ]; }
store_starts() { systemctl is-enabled artisankatha-production && systemctl is-active artisankatha-production; }
store_healthy() {
  [ "$(docker ps -q -f label=com.docker.compose.project=artisankatha-production -f health=healthy | wc -l)" = 5 ]
}
backup_runs() { systemctl is-enabled artisankatha-backup.timer && systemctl is-active artisankatha-backup.timer; }
# 26 hours: a night's run, and time for a slow one.
backup_fresh() { [ -n "$(find /srv/artisankatha/production/last-backup -mmin -1560)" ]; }
tunnel_key() { stat -c '%U %a' /etc/cloudflared/artisankatha-production.json | grep -qE '^root [46]00$'; }
no_certificate() { [ -z "$(find /root/.cloudflared /home/*/.cloudflared /etc/cloudflared -name cert.pem 2>/dev/null)" ]; }
tunnel_up() { systemctl is-enabled cloudflared && curl -fsS -m 5 http://127.0.0.1:20241/ready; }

echo "The server"
rule "every file of host/etc is on the server${different:+, but not$different}" same_files
rule "updates install themselves, and restart at 04:30 if they must" updates
rule "the clock is India's, and in step" clock
echo "Who gets in"
rule "SSH refuses root" sshd_says "permitrootlogin no"
rule "SSH refuses passwords" sshd_says "passwordauthentication no" "kbdinteractiveauthentication no"
rule "SSH lets in ops and release alone" ssh_lets_in ops release
rule "ops has sudo, which always asks for a password" ops_by_password
rule "deploy has Docker and no sudo" deploy_only_docker
rule "release's one key runs release's program and nothing else" release_key
rule "release's program is root's, and the same as this folder's" release_program
rule "sudo lets release run that program, with no password, and nothing else" release_sudo
rule "release is in no group but its own" release_alone
rule "the firewall lets in SSH alone" firewall
rule "no TCP port but SSH's is open to the network" only_ssh_listens
rule "no container's port is open to the network" containers_closed
echo "Ready for the store"
rule "Docker 28 or later, started with the server" docker_ready
rule "the store's folder is deploy's" store_folder
rule "deploy's sign-in to GitHub's registry is saved, for deploy alone" registry
echo "The store (its rules fail until the first deploy)"
rule "its settings are deploy's alone" settings_private
rule "it starts with the server" store_starts
rule "its five containers are healthy" store_healthy
rule "its backup runs every night" backup_runs
rule "its last whole backup is less than 26 hours old" backup_fresh
echo "The Tunnel"
rule "its key is root's alone" tunnel_key
rule "the sign-in that can change every Tunnel is gone" no_certificate
rule "it is connected, and starts with the server" tunnel_up

if [ -e /run/reboot-required ]; then echo "An update waits for the restart at 04:30"; fi
[ "$failed" = 0 ] || {
  echo "$failed failed"
  exit 1
}
echo "All good"
