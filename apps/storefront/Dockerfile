# The storefront image (ADR 0146): Next.js's standalone server, built from the workspace with the
# network off, so the build can reach neither the backend nor anything else; a page that next build
# draws ahead of time never calls Medusa. The public values are the build's only inputs: next build
# writes them into the pages and into the security headers (ADR 0105), so an image is built for one
# set of values, from one commit. No secret takes part. Build it from the repo's root:
# docker build -f apps/storefront/Dockerfile --build-arg NEXT_PUBLIC_SITE_URL=… .
#
# Node 24.22, as .nvmrc names it, pinned by the digest of the image's multi-platform index (Node
# 24.22.3 and npm 11.19.1, the npm that package.json asks for), so an amd64 build and an arm64 build
# start from the same release. Move the digest in both Dockerfiles together, with a build of both
# images.
FROM node:24.22-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_AUDIT=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_UPDATE_NOTIFIER=false

# The dependencies of this app and the shared package from the one lockfile, keyed on the manifests
# alone, so a change to the code never reinstalls. Every workspace's manifest is copied, since the
# lockfile names them all; only the two this image needs are installed. allowScripts in
# package.json decides which install scripts run, as on the Mac (ADR 0015).
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
COPY apps/backend/package.json apps/backend/
COPY apps/storefront/package.json apps/storefront/
COPY packages/shared/package.json packages/shared/
COPY tests/e2e/package.json tests/e2e/
COPY tests/lhci/package.json tests/lhci/
RUN npm ci -w apps/storefront -w packages/shared

# The build: the shared package, which Next.js compiles from its TypeScript into the server's own
# files (ADR 0003), then the app, then next build with the network off. The public values are build
# arguments, seen by this stage alone and unset when none is given, declared after every other
# layer so the Mac's build and production's of one commit share the layers above them. No page
# drawn ahead of time reads APP_ENV, so the build is given none.
FROM deps AS build
COPY packages/shared packages/shared
COPY apps/storefront apps/storefront
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_MEDIA_URL
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ARG NEXT_PUBLIC_CF_BEACON_TOKEN
RUN --network=none npm -w apps/storefront run build
# The server's source maps, which the standalone output leaves behind: with them an error report
# names a file and a line of the store's own code (ADR 0150). No page serves them.
RUN cd apps/storefront/.next/server && find . -name '*.js.map' \
    -exec cp --parents -t ../standalone/apps/storefront/.next/server {} +

# The standalone output mirrors the workspace, since its trace starts at the repo's root: the
# server and the packages it reads land in /app, and the build's static files, public/ (the emails'
# mark among them) and content/, which the pages read at request time, go beside the server.
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/apps/storefront/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/storefront/.next/static ./apps/storefront/.next/static
COPY --from=build --chown=node:node /app/apps/storefront/public ./apps/storefront/public
COPY --from=build --chown=node:node /app/apps/storefront/content ./apps/storefront/content
USER node
EXPOSE 3000
# The commit the image is built from, when the build is given GIT_SHA: the release in an error
# report, and a label beside the repository that GitHub's registry links the image to on its first
# push. Declared last, so a new commit reuses every layer above.
ARG GIT_SHA
ENV GIT_SHA=${GIT_SHA}
LABEL org.opencontainers.image.revision=${GIT_SHA} \
      org.opencontainers.image.source="https://github.com/sugchh/artisankatha"
# The slim image has no curl, so Node's fetch reads the storefront's own /health.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=5s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/storefront/server.js"]
