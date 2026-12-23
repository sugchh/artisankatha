# ArtisanKatha

A Medusa backend (`apps/backend`), a Next.js storefront (`apps/storefront`) and one shared package (`packages/shared`): npm workspaces that Turborepo runs. The owner is learning to build the store, in one small pull request after another.

## Read first

- `CONSTRAINTS.md` is the bar for every pull request. Meet it as written. When a change can't, say so and stop.
- `CODING_STANDARDS.md` holds the judgement rules: code keeps to them, and a review applies them.
- `CONTEXT.md` holds the store's words. Use them in code, tests and copy.
- Storefront UI: start at `DESIGN.md`, the Haat design that `apps/storefront/src/app/theme.css` follows. Classes, buttons, fields and the header's account and bag keep to ADRs 0036–0038.
- `docs/adr/` holds the decisions. Read the record for the part you touch, and keep to it until a new record replaces it.

## Skills

- The skills in `.claude/skills/`, but the store's own `artisan-product-intake`, come from their authors and stay as they wrote them, so Prettier skips them.
- An ADR wins over a skill. `building-storefronts`' React Query patterns don't apply: every call to Medusa runs on the Next.js server (ADR 0003).
- A shadcn part comes in with its CLI's `add` and takes its look from `DESIGN.md` (ADR 0040). shadcn's `apply` and `init` overwrite components, fonts and `theme.css`.
- `CONTEXT.md` is the glossary, whatever name a skill gives it. Issues are this repo's GitHub Issues, through `gh`.

## Who does what

- You run every command the owner asks for, git and GitHub included: commit, push, merge, a pull request, an issue, a release. The owner runs none by hand. Then say what you changed, what you left alone and what worries you.
- A change reaches `main` through a pull request, and a `v*` tag comes from GitHub's release run: the hooks refuse a push to `main` and every `v*` tag (ADRs 0152 and 0153).
- The owner types every secret: into `apps/backend/.env`, `apps/storefront/.env.local` and `deploy/.env`, into `settings.sh` and `sudo`'s prompt on the server, and into GitHub's secrets. A key you type stays in your transcript. A setting's name is in the `.env.example` beside it.
- A step on the server runs from the owner's Mac, which holds `ops`'s key, when the owner asks for it (ADR 0156).
- Ask the owner first, in one line with your recommendation, when a change alters what a shopper sees, adds a dependency or sets an architecture decision. Each of those gets an ADR.

## Checks

Run both from the repo's root, on the Node that `.nvmrc` names.

- `npm run check`: the format, the skip guard, the types, the lint, the unit tests and the build.
- `npm run test:integration`: the backend's tests on Postgres. Start the services first with `docker compose up --wait`. In a cloud session, start Docker's daemon before that, in the background (`dockerd >/tmp/dockerd.log 2>&1 &`), and wait until `docker info` answers.

## What the code keeps to

- A test comes first and fails first. A case for code that already works goes red on a deliberately broken copy of it, then green on the real one.
- Medusa counts in rupees. `toPaise` in `packages/shared` turns an amount into whole paise, and `formatINR` writes it for a shopper.
- Every call to Medusa runs on the Next.js server (ADR 0003).
- A shopper's session is Medusa's token in an httpOnly cookie (ADR 0005).
- Payments stay in Razorpay's Test Mode, and a key id starts with `rzp_test_` (ADR 0010).
- A committed test talks to fakes alone, since GitHub's check has no keys: a browser test to the ones in `tests/fakes`, which Playwright starts on this machine, and a backend test on Postgres to its stand-in in process (ADR 0118).
- A trial of your own, which you don't commit, talks to the real services on the owner's development accounts. Their keys are in the main checkout's `apps/backend/.env`: read them into the process and print none. Shiprocket's bookings stay on its fake (ADR 0141).
- An old test case for a later slice comes in as `it.skip("slice NN: …")` (ADR 0011).
