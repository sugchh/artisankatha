---
status: accepted
---

# Sign in counts its failures, and answers the Admin's email plainly

Until lesson 88, Sign in went to Medusa's own route, which counts nothing. A script could try a password list against one shopper's email all day. The old store puts its own route at Medusa's path and counts failures in Redis, five in 15 minutes by the shopper's address and five by the email (its ADR-226 and ADR-230). Lesson 88 brings that across, closes the other ways to Medusa's own sign-in route, and answers the Admin's email in plain words.

- `POST /auth/customer/emailpass` is the store's own route. Medusa registers static routes before routes with path parameters, so this path, in any case of its letters, reaches the store's route and never Medusa's `/auth/:actor_type/:auth_provider`. The store's route checks the password through Medusa's auth module and makes the token with Medusa's own helper, as Medusa's route does.
- The shared `SignInBody` parses the body: the email trimmed and in lower case, the password as typed. Then the route counts the try against the two `sign_in` rows of ADR 0091, the address and then the email, before any password is checked. Over either limit the answer is 429 `rate_limited` with `Retry-After` in seconds.
- A wrong password and an unknown email get one answer, 401 `invalid_credentials` in the shared words. A sign-in that works is forgotten: `forgetSignIn` clears the email's count and takes back this try's hit from the address, without clearing the address's failures. So the rows count failures only, and a shopper's own sign-ins never reopen an address's guesses at other accounts.
- The shop and Admin share one sign-in for each email. The Admin's email and password, typed into the shop, get 403 `admin_email`: "This email signs in to Admin. Use another email to shop." No token is made, so no shopper account can be made on the Admin's sign-in, which the old store did. The words come only after the password matched, so a wrong guess on the Admin's email still gets the neutral 401. The owner chose these words on 8 December 2026.
- Medusa's own route checks a password for any kind of account the path names, read decoded, on GET as well as POST. So `/auth/%63ustomer/emailpass`, a GET to the shop's path with a body, or `/auth/seller/emailpass` checked a shopper's password with no count, and the GET answered a token. The rehearsal proved the GET. `refuseOtherSignIns`, on Medusa's pattern for GET and POST, answers 404 to every emailpass sign-in but Admin's, before any password is checked.
- `requireActorAssociation: { emailpass: true }` in `medusa-config.ts` makes Medusa's own route sign in only an account that the sign-in already names. Without it, Admin's `/auth/user/emailpass` checks a shopper's password with no count and answers 200 or 401. The store's own route doesn't read this setting, so a registration left half-made still gets a token that names no customer, as ADR 0092 needs.
- Sign in's page says "That's a lot of tries. Wait up to 15 minutes, then try again." above the form, in place of the shared "a moment". The owner chose those words on 8 December 2026. The old `password-pages.test.tsx` pins the old words, so its one line changes to these. The Admin's words sit under the email, which takes the focus, as Register's `account_exists` does: the email is what to change. The design check moved them there from above the form.
- The storefront reads Sign in's codes from its own table of refusals, and no longer reads Medusa's "Invalid email or password" as a wrong password. Since the store's route answers its own code, those words mean something else answered, so Sign in reports it as a failure. This replaces that part of ADR 0092.
- The old `account-password.spec.ts` and `contracts/password.test.ts` come whole. Every case of the integration file makes its account through the emailed code (slice 51) or resets a password (slice 53), so all eleven wait. A second block of the store's own cases proves Sign in's answers and its limit now. The old unit case for `forgetSignIn` runs.

## Considered options

- The store's route at Medusa's path, as the old store. Chosen.
- Count in a middleware before Medusa's own route, and forget a success when the answer is 200. Rejected: Medusa's route can't answer `invalid_credentials` or refuse the Admin's email, and forgetting after the answer is sent races the next try.
- Refuse only the shop's path spelled another way. Rejected after the security review: a GET, and any made-up kind of account, still reached Medusa's route. Letting emailpass through on the pattern for Admin alone is one rule that covers them all.
- Count Admin's own sign-in too. Not now: Medusa counts none of Admin's tries either (12 wrong passwords in a row, all answered). The owner chose an Issue for round 3's Admin roles lesson on 9 December 2026.

## Consequences

- A script gets five failures in 15 minutes per address and per email, then 429s. Five wrong tries on one email lock its Sign in for up to 15 minutes, from any address. Someone who knows a shopper's email can do that on purpose; the reset link in slice 53 clears it (Issue).
- On your Mac and on GitHub every shopper is `unknown`, as in ADR 0091, so five failures in 15 minutes from anyone lock everyone. The browser tests empty their Redis database at each start, and the backend's tests send an address of their own.
- An unknown email answers faster than a wrong password, since only a known email's hash is checked. The time tells a careful script which emails have accounts (Issue).
- The old store's code has the same open ways in, but its edge answers 404 to every `/auth` path on its API host and lets `/auth/user/*` through only behind Cloudflare Access. So none of them reaches it from the internet. Round 4's edge can do the same here; the backend's own guards hold without it.
