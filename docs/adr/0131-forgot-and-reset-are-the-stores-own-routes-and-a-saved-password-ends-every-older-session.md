---
status: accepted
---

# Forgot and Reset are the store's own routes, and a saved password ends every older session

Slice 53 in round 3. The store had no way to set a forgotten password, and Sign in and Register both promised one ("set a new password"). Nothing took back a session before its 30 days (ADR 0094, Issue 49 item 1), and Sign in answered an unknown email faster than a wrong password (Issue 49 item 3). The owner chose on 16 December 2026: the store's own reset route, sending straight through SES, and the shopper signed in on this device after a new password.

## Forgot

- `/forgot-password` asks for the email and sends the link. Sign in links to it under the password, on the left edge, where the old store put it at the right (the owner kept DESIGN.md's Left Edge Rule). Register's answer for an email that has an account links to it too, with the email filled in.
- Its answer is the same whatever the email: "If there's an account with asha@example.com, a link to choose a new password is on its way. It works for 15 minutes." The email typed comes back from its cookie (`ak_email`, ADR 0092).
- `POST /auth/customer/emailpass/reset-password` is the store's own route at Medusa's path. The shared `PasswordResetBody` lowercases the email, Register's rows count the request (ADR 0091), and the route answers 201 at once. Then it makes Medusa's token with the auth module's own `createPasswordResetToken`, signed as Medusa signs it (`purpose: "reset"`, the token row's `jti`, 15 minutes), and sends the link straight through SES. Medusa's own route publishes the token on its event bus, from where a notification would keep it on its row (Issue 279 item 1).
- The link goes only to an email whose sign-in has a shopper's account: never to an unknown email, a registration nobody confirmed, or the Admin's, whose password the shop never changes (ADR 0093). Since the answer goes before any of this, neither its words nor its time say which.
- An email has one live link: a new one replaces the one before it. Medusa ends the old token and makes the new one in two steps, so two requests at once left two links live, and the second still saved after the first did. Since 26 December 2026 the token is made under the email's lock, which Register, the account's creation and Google's connect take (ADR 0167 has its name in Redis). The email goes out after the lock is given back, so a slow SES holds nobody up. So of two links asked for at the same moment, the email of the replaced one can come last. Its page says that it was replaced, and the other email's link works.

## The link and Reset

- The email's link is the storefront's `/reset-password/<token>`. Its route handler moves the token into an httpOnly cookie for 15 minutes (`ak_reset`, `__Host-` over https) and answers 303 to `/reset-password`, so the token leaves the address bar, the history and the referrer at once. It keeps only what reads as a live link for an email, so a made-up link can't put words of its own on the page.
- `/reset-password` reads the token's claims, unchecked, for its email and its minutes: "Choose a new password" for that email, the shared rule as the hint, "Saving it signs you out on every other phone and computer." and Save password. A link past its 15 minutes, a spent one or none: "This link has expired", with Send a new link and Sign in. The page's title says which.
- Save checks the shared rule for the link's email first, so a refused password leaves the link working. `POST /auth/customer/emailpass/update` is the store's own route at Medusa's path, because Medusa's own spends the link before anything else: it checks the token without spending it, checks the rule, spends the token through the auth module, saves the password, and clears Sign in's count for that email. The address that saved it takes back as many of its own tries as the email had, at most what it holds, so a shopper locked out by wrong guesses signs in at once, while an address that guessed at other accounts keeps those guesses. The old store cleared the whole address row, which an attacker's own password could clear between rounds of guessing. The route refuses the Admin's sign-in too.
- The spending and the saving run under the email's lock together, since 26 December 2026. Medusa finds a token and then ends it, so two saves at once through one link both answered that they saved, and only one password was kept. Now the second is refused, as any used link is. A save that waits 10 seconds for the lock gives up and leaves the link working. On the owner's Mac the lock takes 0.4 ms, the median of 300, and a whole save 210 ms with it or without, most of it the password's hash.
- The form carries the link's email for a password manager, which saves the new password under it.
- Then the storefront signs in with the new password as Sign in does, moves the bag, and opens Account. The OWASP Forgot Password Cheat Sheet would send the shopper to Sign in instead; the sign-in here is an ordinary one, through the same route and its count.
- Medusa's own reset and save, reached by another spelling such as `/auth/%63ustomer/…`, are refused for anything but Admin's own sign-in, as ADR 0093 keeps Medusa's sign-in. Admin's own reset counts against Register's rows and does nothing but answer 201 for an email that names no Admin user: each reset replaces the email's live link, so a shopper's link must never be replaced through it. Medusa's own check reads a save's token before the store's refusal, so another spelling can spend a link but never save a password.

## Every older session ends

- Emailpass writes when a password was saved, on the sign-in's own row, and Medusa 2.23.1 checks a token against it only when one is refreshed. The store's middleware on every Store route reads a shopper's token as Medusa reads it and answers 401 to one issued before that second. The storefront then sends the shopper through `/login/ended` to Sign in, which says the session ended (ADR 0094). Since ADR 0217 the same check refuses a token whose sign-in is gone, as once the account is closed.
- The old store kept the cut-off in the account's metadata, and so refused any account update that carried metadata. Here no Store route writes the sign-in's row, so an update with metadata keeps the sign-out; the old case says that now.
- A new token in the same second as the save stays good, as Medusa's own check counts whole seconds too.

## The same time for any email

Sign in answers an unknown email after the same scrypt work as a wrong password (`checkAgainstNoHash`, Node's own scrypt at the store's settings, ADR 0089), so its time no longer says which (Issue 49 item 3).

## The old tests

- Running now: the reset cases of `http/account-password.spec.ts`, reading the link from the fake SES; `contracts/password.test.ts`'s Forgot body; `lib/password.test.ts`, brought whole with the store's client name; `reset-password/[token]/route.test.ts`, its one case with a live link's token where it used `head.body.sig`, which the route no longer keeps; Forgot's and Reset's cases of `actions/password.test.ts` and `password-pages.test.tsx`; and `tests/e2e/account/password.spec.ts`, whole, its two journeys waiting.
- Still waiting: cases that send or read the security check (slice 55), Google (slice 54), and Details' Change password and Sign out (slice 56). The store's own cases and journeys walk the same steps without them.
- The case of a link that SES didn't take, in `password-link.unit.spec.ts`, hands over a lock since 26 December 2026, as the token is made under one. What it expects is unchanged.
- Three rows of the speed budget load now: `/register/confirm`, `/forgot-password` and `/reset-password`, the first and last with the cookie their page reads.

## Consequences

- A shopper who opens the link after 15 minutes asks for another. Gmail's own delay is rarely that long.
- Saving a password signs every other browser out, which the page says before Save.
- No email says a password was changed: the link only ever goes to the account's own inbox.
