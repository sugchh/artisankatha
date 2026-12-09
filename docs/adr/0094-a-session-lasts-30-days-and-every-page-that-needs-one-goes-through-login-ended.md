---
status: accepted
---

# A session lasts 30 days, and every page that needs one goes through /login/ended

Until lesson 89, a shopper's token lasted Medusa's default day, and a page that needs the shopper sent anyone it couldn't name straight to Sign in. A session Medusa refused stayed in its cookie, since a page can't drop a cookie while it renders. The old store keeps a shopper signed in for 30 days and drops a refused session in a route handler, `/login/ended` (its ADR-226 and ADR-230). Lesson 89 brings both across.

- The shared `CUSTOMER_SESSION_DAYS`, 30, is Medusa's `jwtExpiresIn` and the session cookie's Max-Age, so a token and its cookie end together. This replaces ADR 0005's one day. Medusa has one setting for every kind of account, so an Admin sign-in's token lasts 30 days too. The dashboard trades it at once for its own session cookie, which lasts 10 hours (Medusa's `sessionOptions.ttl`). The owner chose 30 days for every account on 9 December 2026.
- Nothing renews a token. Medusa's `POST /auth/token/refresh` makes a token of the full life from any token it accepts, and from Admin's session cookie. With 30 days, a stolen token, or a script in Admin's tab, could get 30 more days as often as it asked; the security review found this. `refuseRenewals` answers 404 unless the request carries a token that names no account yet and no Admin session. That is Register's token, which Register swaps once for one that names the account it made.
- `GET /login/ended` asks Medusa for the customer once more, with the session's token. Medusa takes it: back to the page. Medusa refuses it with a 401: the handler drops the session cookie alone, and Sign in opens with `?session=ended`. No session, or no answer from Medusa: Sign in. Each way keeps the way back, read through `safeReturnPath`. Only Medusa's own refusal drops the cookie, so a link from another site can't sign a shopper out, and the bag stays.
- Every page that needs the shopper (the account, the checkout and an order's page) sends one it can't name to `/login/ended`, never straight to Sign in. This replaces that part of ADR 0092. Next.js 16's router keeps a page it has shown, its redirect included, and a Server Action that sets a cookie and then redirects doesn't tell it to forget. So lesson 87's way back failed: a shopper who opened the account signed out landed on Sign in again once signed in, now signed in. The rehearsal proved it on `main` at `a64020a`, and a browser case of the store's own holds it. The router never keeps a route handler's answer, so it asks `/login/ended` again each time. The checkout's two Server Functions keep `signInPath`: their page went through the check first.
- Sign in says "You've been signed out." over "Sign in again to carry on." in an information notice above the form. It shows only when the address says `session=ended`, nobody is signed in and there is no refusal, so a link that carries the words can't tell a signed-in shopper otherwise. The owner asked for a line on 9 December 2026. The design check set it as DESIGN.md's Notices set a title and a line, and chose "You've been signed out." over "You were signed out.", since it says how things stand. DESIGN.md's Notices gains one sentence for it, which the owner said yes to on 9 December 2026.
- `readSession` waits for the request before it reads the clock. Next.js refuses `Date.now()` in a prerender that has the cookies, such as a link's prefetch of Sign in, and lesson 89's Sign in reads the session.
- The old `app/login/ended/route.test.ts` comes whole. Three of its lines pinned the old store's code: the read's headers go as `readStore`'s fourth argument itself (ADR 0034), the refused session's Sign in says `session=ended`, and Sign in's path leaves the account out, as the store's other paths do. Its second case's first call now goes back to the page, which the case doesn't check. The store's own cases check each answer.

## Considered options

- Every page through `/login/ended`. Chosen: one rule, in the route handler this slice brings anyway, and the browser always asks a route handler again.
- Sign in returns with a full page load, as the old store's route handler answers a 303. It would also fix the replayed redirect, but it changes lesson 87's form and its Server Function, and the old tests that pin them.
- `Clear-Site-Data: "cookies"` on `/login/ended`. Rejected: it drops the bag too.
- A token life for each kind of account: 30 days for a shopper from the store's own routes, Medusa's day for Admin. Register's last call is Medusa's refresh, so this needs a route of the store's own for it (Issue).

## Consequences

- A visitor who isn't signed in costs a page that needs the shopper one more request, the 303 from `/login/ended`.
- A loop between a page and `/login/ended` needs Medusa to refuse a token and then take it within a moment.
- A token still can't be taken back before its 30 days end. Sign out drops the cookie only. A password reset (slice 53) must refuse the tokens made before it, and then `/login/ended` drops them (Issue).
- Admin's own sign-in token lasts 30 days. A leak of it before the dashboard trades it would last that long, and only a new `JWT_SECRET` ends it.
