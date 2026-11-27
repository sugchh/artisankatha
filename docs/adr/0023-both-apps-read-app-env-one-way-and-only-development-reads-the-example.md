---
status: accepted
---

# Both apps read APP_ENV one way, and only development reads .env.example

Until lesson 30 the storefront's `next.config.ts` loaded `.env.example` whenever `APP_ENV` was unset, and the example set `APP_ENV=development`. So a production-mode start that forgot `APP_ENV` read the example, ran as development and skipped production's rules (Issue 81, item 1). The backend read no example at all, and a fresh clone's backend stopped with seven lines (Issue 84, item 1). `appEnvViolation` saw only `NODE_ENV=production`, and Medusa treats `NODE_ENV=prod` as production too.

Now `runningAppEnv` in `packages/shared` is the one reading. A process runs as the `APP_ENV` it was given. A process with no `APP_ENV` runs as development, unless it is in production mode: then it runs as none. Production mode is any `NODE_ENV` but development and test, so `prod` counts, and so does a value the store doesn't know. A blank value counts as unset. Both apps fill a value that their own env file doesn't hold from `.env.example` only when `runningAppEnv` says development. `appEnvViolation` refuses a start exactly when it says none. Neither example names `APP_ENV`. The first line of a refusal names the `APP_ENV` the process runs as, or says `no APP_ENV`.

A process that runs as development in production mode, such as a server started with `APP_ENV=development`, reads the example too. So the backend refuses a value marked `not-for-production` in production mode, whatever `APP_ENV` says, and such a server can't sign tokens with the example's secrets, which are in git. The rest of production's rules, `https` origins and a live Razorpay key, still follow `APP_ENV`.

The check builds the storefront for development, and says so: the root's `check` script sets `APP_ENV=development`, and Turborepo passes it to the build. The pre-push hook and the workflow both run that script.

## Considered options

- Keep the old condition and only take `APP_ENV` out of the storefront's example. A start that forgot `APP_ENV` would be refused. A build that forgot it would still read the example and write `http://localhost` addresses into a production build's pages, and only the start would notice.
- No fallback in either app, and a copied env file in the workflow and the hook. Two more places would copy files, and a fresh clone would need a step before it starts.
- Refuse `APP_ENV=development` in production mode. The check's build and a local production build run exactly so.
- Read the example only outside production mode. The check's build runs in production mode, so it would need its values another way, and the marked secrets are refused in production mode anyway.

## Consequences

- `npm run build` in `apps/storefront` needs `APP_ENV=development` on a Mac, unless `.env.local` holds the two public addresses. So does `next start` of that build.
- A backend with no `.env` starts in development on the example's values, which point at the Postgres and Redis of `compose.yaml` on this machine.
- A start with `NODE_ENV=prod` or `NODE_ENV=staging` and no `APP_ENV` is refused. Before, it ran as development.
- `medusa start` runs in production mode, so a local start on the example's two secrets is refused: it needs secrets of its own in `.env`. `medusa develop` and the tests run as before.
- `next start` runs `next.config.ts` and `register()` in one process (Next.js 16.4.6, tried on 27 November 2026): with `APP_ENV=development`, the backend's address came from the example.
- `process.loadEnvFile` throws `ENOENT` when `.env.example` is missing. An image that leaves the example out can't run as development. Round 4's images run as production.
- The check reads no secret and needs none, since its settings come from the examples. GitHub gives a run that Dependabot started only Dependabot's secrets, so a check that read an Actions secret would fail on the bot's pull requests. `scripts/ci-secrets.test.mjs` fails when a workflow that runs on pull requests names a secret or the token, or gives its token more than `contents: read`, at any level. A secret that a later workflow needs is set with `gh secret set NAME`, which asks for the value, so the value never sits in the shell's history.
