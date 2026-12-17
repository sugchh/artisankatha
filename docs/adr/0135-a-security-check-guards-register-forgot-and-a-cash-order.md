---
status: accepted
---

# A security check guards Register, Forgot and a cash order, where the store has its keys

On 17 December 2026 the store gained Cloudflare's security check (Turnstile), the old store's slice 55 (its ADR-119, ADR-225, ADR-226 and ADR-318). A robot's cash order takes one-of-a-kind pieces off sale until the operator cancels it, and Register and Forgot send email, so each needs a person. The owner made a development widget in their own Cloudflare account, with `localhost` among its hostnames, and put its site key in the storefront's `.env.local` and its secret in the backend's `.env`.

- **Three forms.** Register, Forgot, and the cash order on `POST /store/carts/:id/payment-attempts`. Details' Change password joins with Your details (lesson 121). Sign in has none: its limit on tries guards it (ADR 0093), as the old store chose.
- **No way round them.** Admin's invitation registers on Register's route from Admin's own page, which runs no check, so a registration of Admin's kind gets no emailed code: `POST /auth/verification/request` takes a shopper's token alone. Medusa's own `POST /store/payment-collections/:id/payment-sessions` still opens a cash session until slice 58 refuses Medusa's completion without a payment attempt (ADR 0100), so a cash session there needs a token too, solved for the payment collection. The security review found both.
- **The backend asks Cloudflare.** `lib/turnstile.ts` is the old store's siteverify client, whole: the token under `x-turnstile-token`, the shopper's address when it is known, an idempotency key that is a UUID v5 of what the token was solved for (the cart, or the email) and the token, five seconds a try and two tries, and a refusal when Cloudflare can't be asked. A widget's own secret must get back the form's action and the storefront's host; Cloudflare's test secrets name neither, and pass, so a process in production mode refuses one whatever `APP_ENV` says, as it refuses a fake. A refused check answers 403 `turnstile_failed`, "We couldn't check that you're a person. Please try again." A secret Cloudflare refuses is the store's fault: 500 in words that name no service, and a log line that names the setting.
- **The keys, optional in development.** The owner's choice: like SES (ADR 0127) and Google (ADR 0134), a store without the keys runs without the check, so a fresh clone starts without a Cloudflare account. Without `TURNSTILE_SECRET_KEY` the backend checks nothing; without `NEXT_PUBLIC_TURNSTILE_SITE_KEY` the storefront shows no check. Production needs both, refuses Cloudflare's test keys (`1x…`, `2x…`, `3x…`), and refuses `TURNSTILE_API_BASE_URL`, the fake's address. Neither `.env.example` holds a key.
- **The widget.** The old store's island. Register and Forgot load Cloudflare's script on the shopper's first touch of the form, so no page load reaches Cloudflare. Cash on delivery draws the check once it is chosen and offered, inside its card under its words, as DESIGN.md has it: the card takes a part `below` its label, since a label may not hold Cloudflare's frame. A submission before the token is in is held, and sent once it is, on all three forms: the old checkout let an early Place order through, to be refused. Cloudflare draws its box only when it needs the shopper (`interaction-only`); the row under it says how the check stands, in DESIGN.md's new line, in the delivery check's small notice box. The token goes in a hidden `turnstile_token` field, and each form's Server Function sends it on. `FormSecurityCheck` draws Register's and Forgot's where the store has a site key.
- **The security policy** names `https://challenges.cloudflare.com` in `script-src` and `frame-src`, the old store's policy. `api.js` changes in place, so it takes no `integrity`: the policy limits it instead (modern-web-guidance, secure-external-subresources).
- **Tests talk to the fake Cloudflare.** The backend's HTTP tests run under Cloudflare's always-pass test secret (`setup.js`), and `fakes-start.mjs` points `TURNSTILE_API_BASE_URL` at `tests/fakes/cloudflare`, which vouches for any token under that secret. So every Register, Forgot, cash order and cash session in those tests sends a token, and a case that needs a refused one plays it in the process (`helpers/turnstile.ts`, the old helper). The Razorpay stand-in passes the check's calls on. The browser tests' backend gets the same secret and the fake (`backend.sh`), and each browser that fills one of the three forms serves Cloudflare's script from the checkout journeys' fake (`installTurnstileFake`). The speed budget's shopper and the browser tests' own send the always-pass token as they register. The check's job on GitHub builds the storefront with Cloudflare's always-pass test site key, which Turborepo passes to the build; a Mac's build takes the site key from `.env.local`, and the fake script never sends it anywhere.

## Old cases that change

- `env.test.ts` (storefront): the build's case expects no site key, since `.env.example` holds none, and the two cases of missing values leave its name out: a development store needs none.
- `register/page.test.tsx`: after a refused check the focus goes to the password, which comes back empty, as after any failure said above the form (ADR 0088). The old page focused nothing.
- `turnstile.unit.spec.ts`: the shared body's type is `PaymentAttemptBody` here, where the old one was `PaymentAttemptBodyInput`.
- `security-headers.test.ts`: the policy holds the check's host now, so only the visitor count's hosts (slice 79) come out of the old policy.
- `order.spec.ts` and `razorpay.spec.ts`: a cash session through Medusa's own route sends the check's token.
- `turnstile.unit.spec.ts`'s middleware cases run under the test secret that `setup.js` sets, whatever the machine's `.env` holds.
- `env.unit.spec.ts` (backend) gains the production-mode case of a test key, and the browser tests' `account/register.spec.ts` takes the old file's lines for the check into a case of its own, since the old file also reads the account's pages (slice 56) and the visitor count (slice 79).

## Considered options

- The keys required everywhere, with Cloudflare's always-pass test keys in both `.env.example` files, as the old store had. Rejected by the owner: a test key would stand in for Cloudflare on a Mac without real keys.
- A preload that sends the backend's siteverify call to the fake, as Google's calls go (ADR 0134). Rejected: the store's own client takes an address setting, as Razorpay's, Shiprocket's and SES's do.
- A site key the storefront reads at request time, so the browser tests set it when the storefront starts. Rejected: the old store's name, `NEXT_PUBLIC_…`, is already in the owner's `.env.local`, and Next.js writes such a value into the build.
- The widget in a chunk of its own at the checkout, fetched once cash is chosen, as the old store had it. Rejected after the design review: the row then arrived late and moved Place order under the shopper's pointer. The island draws it with the choice; Cloudflare's script still loads only then.
- Refusing a cash session on Medusa's own route outright. Rejected for now: five old test files open one there, and slice 58 closes that route's completion anyway.

## Consequences

- A development store without the keys takes every form unchecked. Production starts only with both.
- On a Mac whose `.env.local` holds no site key, the browser tests' Register case for the check fails: set one, or Cloudflare's always-pass test key in the shell before the build.
- On the owner's development widget, Cloudflare answered a check solved on `http://localhost:3060` with the host `localhost` and the action `forgot_password` (17 December 2026), so the host check holds on a Mac whose `STOREFRONT_URL` is on `localhost`, at any port.
- The shopper's address that the backend passes to Cloudflare comes from the storefront's header, which the edge sets in round 4 (the Issue of lesson 118).
