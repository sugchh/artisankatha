# ArtisanKatha

A Medusa backend (`apps/backend`), a Next.js storefront (`apps/storefront`) and one shared package (`packages/shared`): npm workspaces that Turborepo runs. The owner is learning to build the store, in one small pull request after another.

## Read first

- `CONSTRAINTS.md` is the bar for every pull request. Meet it as written. When a change can't, say so and stop.
- `CONTEXT.md` holds the store's words. Use them in code, tests and copy.
- `DESIGN.md` is the Haat design: each colour, type size and corner, and how each component looks. A visual change starts there, and `apps/storefront/src/app/theme.css` follows it.
- A class comes from the theme. `npm run lint -w @artisankatha/storefront` refuses one that `theme.css` doesn't make, and names the one to use (ADR 0037).
- A button takes its classes from `buttonVariants` in `apps/storefront/src/components/ui/button-variants.ts`, and a field from `input-styles.ts` beside it. A page adds only its place, such as a margin or a width (ADR 0036).
- The header's account and bag read at request time, in `components/layout/session-links.tsx`. A read there fails soft: it logs with `reportFailure` and shows no count, so the page stays up (ADR 0038).
- `docs/adr/` holds the decisions. Read the record for the part you touch, and keep to it until a new record replaces it.

## Skills

- `.claude/skills/` holds the store's own `artisan-product-intake` and thirteen skills from their authors, added with `npx skills add` and kept as they write them, so Prettier skips them: `building-with-medusa`, `building-admin-dashboard-customizations`, `building-storefronts`, `vercel-react-best-practices`, `shadcn`, and eight of Matt Pocock's: `implement-spec`, `implement`, `tdd`, `codebase-design`, `code-review`, `retro`, `writing-for-agents` and `pr`.
- Where a skill and an ADR disagree, the ADR wins. `building-storefronts`' React Query patterns don't apply here: every call to Medusa runs on the Next.js server (ADR 0003).
- Don't run shadcn's `apply` or `init`: they overwrite components, fonts and `theme.css`. A component's look comes from `DESIGN.md`.
- Issues live in this repo's GitHub Issues, read and written with `gh`.
- The glossary is `CONTEXT.md`. A skill that looks for `GLOSSARY.md` uses it, and none creates a `GLOSSARY.md`.

## Who does what

- The owner runs every git and GitHub command that changes something: commit, push, merge, rebase, tag, release. You edit files, run the checks, and say what you changed, what you left alone and what worries you.
- The owner types every secret into `apps/backend/.env` and `apps/storefront/.env.local`. A setting's name is in the `.env.example` beside it.
- Ask the owner first, in one line with your recommendation, when a change alters what a shopper sees, adds a dependency or sets an architecture decision. Each of those gets an ADR.

## Checks

Run both from the repo's root, on the Node that `.nvmrc` names.

- `npm run check`: the format, the skip guard, the types, the lint, the unit tests and the build.
- `npm run test:integration`: the backend's tests on Postgres. Start the services first with `docker compose up --wait`.

## What the code keeps to

- A test comes first and fails first.
- Medusa counts in rupees. `toPaise` in `packages/shared` turns an amount into whole paise, and `formatINR` writes it for a shopper.
- Every call to Medusa runs on the Next.js server (ADR 0003).
- A shopper's session is Medusa's token in an httpOnly cookie (ADR 0005).
- Payments stay in Razorpay's Test Mode, and a key id starts with `rzp_test_` (ADR 0010).
- No test reaches an outside service. A browser test talks to the fakes in `tests/fakes`, which Playwright starts on this machine, and a backend test on Postgres to its stand-in in process (ADR 0118).
- An old test case for a later slice comes in as `it.skip("slice NN: …")` (ADR 0011).
