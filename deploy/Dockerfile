# The deploy image (ADR 0153): the files the server needs to deploy one commit, and nothing else, so
# nothing is copied to the server over SSH. The build's context is this folder
# (docker build -f deploy/Dockerfile deploy), and BuildKit reads Dockerfile.dockerignore, beside this
# file, which lets in these files alone.
#
# release's forced command, host/usr/local/sbin/artisankatha-release, pulls it by its digest, copies
# /deploy out of it, and runs its switch.sh, which puts each file in place. release.test.mjs holds
# this list to the one switch.sh copies.
FROM scratch
COPY compose.prod.yml Caddyfile settings.sh switch.sh /deploy/
COPY backup /deploy/backup
