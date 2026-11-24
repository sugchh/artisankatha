---
status: accepted
---

# A shopper's session is Medusa's token in an httpOnly cookie

When a shopper registers, Medusa answers a signed token that names the customer. The storefront's server keeps that token in a cookie named `ak_jwt` and sends it to Medusa in the headers of that shopper's own calls. The storefront keeps no session of its own. A password is 8 to 128 characters, the old store's rule. The owner chose both on 24 November 2026.

## Considered options

- Medusa's own session cookie. Medusa then keeps each session in Redis and gives the browser a session id. The shopper's browser never talks to Medusa (ADR 0003), so the storefront's server would have to pass that cookie on by hand in both directions.
- The token in the browser's `localStorage`, the JS SDK's default. A script on the page could read it, and the storefront's server, which makes every call to Medusa, couldn't.
- The token kept on the one Medusa client that every request shares. The next shopper's request would carry it (Issue 16).
- A session table of the storefront's own, with a random id in the cookie. It can end a session at once, and it is one more store to run and to secure.
- A password of 15 characters or more, which NIST SP 800-63B-4 asks for when a password is the only factor. The owner kept the old store's 8. An Issue keeps the question for round 3, where the email code and Google sign-in arrive.

## Consequences

- The cookie is `HttpOnly`, `SameSite=Lax` and `Path=/`, and it lasts one day, as Medusa's token does by default (`http.jwtExpiresIn`). On an https site it is also `Secure` and takes the `__Host-` prefix. `sessionCookie` in `src/lib/account.ts` describes it, and a test holds it.
- The Medusa client stores no token (`jwtTokenStorageMethod: "nostore"`). Every call for a shopper passes `authorization: Bearer …` in its own headers.
- The storefront doesn't read what a token says. Medusa checks the signature on every call, and an answer of 401 means that nobody is signed in.
- A token can't be taken back before it ends. Signing out can only delete the cookie.
- A page that reads the cookie is drawn for each request, is kept out of caches, and asks search engines to leave it out.
- The password travels from the form to the storefront's server and on to Medusa, which keeps a scrypt hash. The storefront keeps it nowhere.
- The storefront's check of a new account is the only check. Medusa 2.22.6 takes any text as a password and as an email. An Issue keeps the backend's own check for round 3.
