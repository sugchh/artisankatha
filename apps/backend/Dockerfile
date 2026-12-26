# The backend image (ADR 0146): Medusa's server, its worker and Admin, built from the workspace and
# run unchanged on the Mac and in production. No setting takes part in the build, and no secret:
# medusa build only compiles, and every check of the settings runs when the image starts. Build it
# from the repo's root: docker build -f apps/backend/Dockerfile .
#
# Node 24.22, as .nvmrc names it, pinned by the digest of the image's multi-platform index (Node
# 24.22.3 and npm 11.19.1, the npm that package.json asks for), so an amd64 build and an arm64 build
# start from the same release. Move the digest in both Dockerfiles together, with a build of both
# images.
FROM node:24.22-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS base
WORKDIR /app
ENV MEDUSA_DISABLE_TELEMETRY=true \
    NPM_CONFIG_AUDIT=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_UPDATE_NOTIFIER=false

# The workspace's manifests, its one lockfile and .npmrc, which both installs below read. Every
# workspace's manifest is copied, since the lockfile names them all; only the two this image needs
# are installed.
FROM base AS manifests
COPY package.json package-lock.json .npmrc ./
COPY apps/backend/package.json apps/backend/
COPY apps/storefront/package.json apps/storefront/
COPY packages/shared/package.json packages/shared/
COPY tests/e2e/package.json tests/e2e/
COPY tests/lhci/package.json tests/lhci/

# The build's dependencies, keyed on the manifests alone, so a change to the code never reinstalls.
# allowScripts in package.json decides which install scripts run, as on the Mac (ADR 0015).
FROM manifests AS deps
RUN npm ci -w apps/backend -w packages/shared

# The build. The shared package first: the Mac's tools read it as TypeScript, which plain Node.js
# can't (ADR 0020), so the TypeScript compiler writes its files that the backend imports into
# dist as CommonJS, with the backend's own esModuleInterop, as its tests compile it. The backend is
# copied after that, so a change to the backend reuses the layer.
# medusa build then compiles the server and builds Admin into .medusa/server/public/admin. It runs
# in production mode, so the settings module reads no .env.example, which no image holds (ADR 0023).
# Last, the image's copy of the shared package's manifest points at dist.
FROM deps AS build
COPY packages/shared packages/shared
RUN npx --no-install tsc packages/shared/src/index.ts --outDir packages/shared/dist \
    --rootDir packages/shared/src --module commonjs --target es2022 --esModuleInterop --noCheck
COPY apps/backend apps/backend
RUN cd apps/backend && NODE_ENV=production npx --no-install medusa build
RUN npm pkg set -w packages/shared 'exports[.]=./dist/index.js'

# The runtime's dependencies: the same two workspaces' production dependencies from the same
# lockfile, so the image runs the tree the tests ran. No install script runs: sharp and the other
# native packages come with their binaries as optional dependencies. A stage of its own, so the
# image keeps no npm cache.
FROM manifests AS runtime-deps
RUN npm ci --omit=dev --ignore-scripts -w apps/backend -w packages/shared

# The runtime, laid out as the workspace, so every package resolves as it does under npm ci. All of
# it belongs to node, since medusa db:migrate makes a migrations folder inside each module package
# that has none, Medusa keeps a photograph uploaded without R2 in static/, and the backend keeps
# Admin's exports in private/ for an hour (ADR 0214). The compiled server takes the backend's place,
# where Medusa runs from.
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=9000
WORKDIR /app/apps/backend
COPY --from=runtime-deps --chown=node:node /app /app
COPY --from=build --chown=node:node /app/packages/shared/package.json /app/packages/shared/
COPY --from=build --chown=node:node /app/packages/shared/dist /app/packages/shared/dist
COPY --from=build --chown=node:node /app/apps/backend/.medusa/server ./
# The invoice's one font, with its licence, which medusa build doesn't copy. The invoice reads it
# from the working directory. The seed's folder is not here: demo data never ships, and a seed run
# mounts the folder at ./seed.
COPY --from=build --chown=node:node /app/apps/backend/fonts ./fonts
# The installed tree is the lockfile's, or the build stops here: no package where the lockfile
# places none, and none at another version (ADR 0146). The script is mounted for this step alone.
RUN --mount=type=bind,source=scripts/check-image-tree.mjs,target=/tmp/check-image-tree.mjs \
    node /tmp/check-image-tree.mjs /app
USER node
EXPOSE 9000
# The commit the image is built from, when the build is given GIT_SHA: the release in an error
# report, and a label beside the repository that GitHub's registry links the image to on its first
# push. Declared last, so a new commit reuses every layer above.
ARG GIT_SHA
ENV GIT_SHA=${GIT_SHA}
LABEL org.opencontainers.image.revision=${GIT_SHA} \
      org.opencontainers.image.source="https://github.com/sugchh/artisankatha"
# The slim image has no curl, so Node's fetch reads Medusa's /health. The start period covers
# Medusa's boot.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=5s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:9000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Medusa's own command, the lockfile's, is the container's first process, so the SIGTERM of docker
# stop reaches Medusa, which finishes its requests and exits. Under npx, npm takes the signal and
# Medusa stops without its shutdown.
CMD ["/app/node_modules/.bin/medusa", "start"]
