---
status: accepted
---

# A shopper already signed in never sees Sign in or Register

On 17 December 2026 the owner found that Sign in and Register drew their forms for a shopper already signed in, under a header that showed the shopper's initial. Neither page asked who was signed in. Sign in read the session cookie only for the line after `/login/ended` (ADR 0094), and Register didn't read it at all. The old store does the same on the live site (its Issue 675). Nothing leaked. Medusa checks the token on every call, and a second sign-in reads the bag with its own token, so another account's cart stays with its owner (ADR 0098). But a shopper who pressed Back after signing in, or opened a link to Sign in, was asked to sign in again. The owner chose the fix the same day.

- Sign in and Register ask Medusa first, through `isSignedIn` in `lib/data/account.ts`. It is the customer read that the header makes in the same render, so it costs no second call. A shopper Medusa names goes on before any form, to the page in `next` (read through `safeReturnPath`), or to the account. `/login?next=/checkout` opens the checkout. A `next` that names Sign in, Register or another site goes to the account, as it does after a sign-in.
- A read that fails counts as signed out, and the form shows. While Medusa doesn't answer, the way in stays in reach, and the header reports the failure from the same read. A session Medusa refuses counts as signed out too. Its cookie stays until the next sign-in, or until a page that needs the shopper sends it through `/login/ended`.
- Sign in no longer reads the session cookie itself. The line after `/login/ended` shows whenever the address asks for it and there is no refusal. A signed-in shopper never reaches it, so a link that carries it can't tell them they were signed out. This replaces ADR 0094's test of the cookie for that line.
- Forgot your password, Reset and Register's code step stay open. The link in the password email must work in a browser that is signed in, and Reset signs that browser in as the link's shopper (ADR 0131).
- Next.js keeps a page's redirect in its router (ADR 0094), so the rehearsal walked both ways on the production build. Signed in, Forgot's "Back to sign in" went to the account. After Sign out, the header's Sign in showed the form, and its Create an account showed Register. Back after signing in passed Sign in and Register and stayed on the account. Two browser cases in `account/sign-in.spec.ts` hold all of it.

## Considered options

- Send the shopper on from each page. Chosen: one check where each page already reads its query, with the read the header makes anyway.
- Show "You're signed in as Asha" in place of the form, with links on. Rejected: a page the router keeps would still say it after Sign out, and a signed-in shopper has nothing to do there.
- A check in a proxy (Next.js 16's `proxy.ts`) before the pages. Rejected: the store has no proxy, and one would either ask Medusa on every request or trust the cookie's claims.
- Trust the cookie's claims, as `readSession` does. Rejected: a token Medusa can't confirm while it doesn't answer would send the shopper to an account page that can't draw, with no form in reach.

## Consequences

- As ADR 0048 says of any page that redirects at request time, a signed-in shopper's Sign in or Register answers 200, and its React data carries the redirect (`NEXT_REDIRECT;replace;/account;307`). The redirect replaces the page in the history, so Back never lands on it. With JavaScript off, the page shows its frame and no form.
- The speed rows load Sign in and Register as a visitor, with no session cookie, so they measure what they did before.
- Forgot's "Back to sign in" takes a signed-in shopper to the account.
