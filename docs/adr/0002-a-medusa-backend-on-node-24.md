---
status: accepted
---

# The backend is a Medusa 2.22 application on Node 24, Postgres 16 and Redis 7

The store's backend is a Medusa application in `apps/backend`, at release 2.22.6. It runs on Node 24. It keeps its data in Postgres 16 and its Admin sessions in Redis 7, the two services in `compose.yaml`. TypeScript stays at 5.9.3 in every workspace. The owner chose these on 17 November 2026.

## Considered options

- Medusa 2.21.1, the old repo's release. It pins zod 4.2.0, which has a known flaw (the old repo's Issue 578). Medusa 2.22.6 pins zod 4.6.6 itself.
- Medusa 2.22.7. It was four days old, and this repo waits a week before it takes a new release of an npm package.
- Node 22, which the repo ran until now. Its fixes end on 30 April 2027, and Node 24's end on 30 April 2028. Medusa asks for Node 22.22.0 or later.
- Postgres 18 and Redis 8. Medusa's docs name no version, the old store runs 16 and 7, and Medusa 2.22.6 passed its migrations and tests on them.
- TypeScript 7. Medusa's CLI loads TypeScript files through ts-node, which needs an extra package for TypeScript 7.

## Consequences

- `.nvmrc` says `24`, and `devEngines.packageManager` says npm 11.19 or later, the npm that Node 24 brings.
- The backend's tests use Jest and `@medusajs/test-utils`, because Medusa's test runner is built for Jest. The shared package keeps Vitest.
- The tests start a real Medusa on a real Postgres. They run as `npm run test:integration`, apart from `npm run check`, and the one CI job starts the Compose services for them.
- The backend reads every setting from the environment. `.env.example` holds names and safe development values, and `.env` stays out of git.
- Medusa's events, workflows and locks stay in memory for now. Redis takes them before production.
- The backend doesn't import `packages/shared` yet. The lesson that first needs it decides how.
