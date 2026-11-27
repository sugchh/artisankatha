---
status: accepted
---

# The backend checks its settings at start

Until lesson 29, `medusa-config.ts` read each setting with a small `setting()` function. A missing value stopped the start, one name at a time. A value of the wrong shape went through, and nothing kept a development value out of production.

Now `apps/backend/src/config/env.ts` is the one place that reads `process.env`. It reads every setting once, as the module loads, checks each one's shape with zod from `@medusajs/framework/zod`, and exports a frozen `config`. `medusa build` only compiles and needs no value. Every other command that loads `medusa-config.ts`, and Jest, needs every value, and one refusal lists each missing or wrong value by its name, never by its value. In production the module also refuses a local CORS origin, a value marked `not-for-production` and a Razorpay test key. This follows the old repo's ADR-82. The owner chose the same design for the storefront on 27 November 2026 (ADR 0018), and the backend follows it.

## Considered options

- Keep `setting()` and add checks one at a time. The checks would spread through `medusa-config.ts`, with no test.
- Fill a missing value from `.env.example` in development, as the old module does. Lesson 28's Issue 81 shows that such a fallback can hide a forgotten `APP_ENV`. Lesson 30 sets one rule for both apps.

## Consequences

- The backend has unit tests. `jest.config.js` picks them with `TEST_TYPE=unit`, as Medusa's own projects do, and the HTTP tests with `TEST_TYPE=integration:http`. Medusa's docs call the unit script `test:unit`. Here it is `test`, so `turbo run test` runs it in the check.
- The old `config/__tests__/env.unit.spec.ts` comes in with 28 of its 36 cases skipped for slices 26, 33, 34, 43, 50, 55, 60, 63, 66, 76 and 79 (ADR 0011), and 23 of its lines under `@ts-expect-error` (ADR 0019). Five cases of this store's own test the rules the backend has today.
- The old file has three changes, and none of them changes what a case checks. `parseDotenv` comes from `node:util`, whose `parseEnv` reads the 13 values of `.env.example` as dotenv does, so the backend names no `dotenv`. The marked business record is made by a function when a case asks for it, because the record arrives with slice 26 and the file couldn't load without it. The three cases that use the record call that function.
- A build is the command's first word, `build`. The old module looked for the word anywhere in the command, so `medusa exec <script> build` would run with no check at all.
- `.env.example` holds no `APP_ENV`. A copied example in a production-mode process then has none, and `appEnvViolation` refuses the start. With `APP_ENV=development` in the file, the copy would declare itself development and skip production's rules.
- Razorpay's keys are two, both or neither. The webhook's secret joins them in lesson 51.
- A backend with no `.env` stops with seven lines, one for each missing value, until lesson 30.
