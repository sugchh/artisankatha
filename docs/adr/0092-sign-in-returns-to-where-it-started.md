---
status: accepted
---

# Sign in returns to where it started

Until lesson 87, Sign in always went to the account. A shopper who pressed Checkout landed on Sign in, signed in, and then had to find the bag and the checkout again. The old store carries the page to return to through Sign in and Register (its ADR-226 and ADR-230), and lesson 87 brings that across.

- Every page that needs a session sends a shopper who isn't signed in to `signInPath(<its own path>)`: the account, the checkout and its two Server Functions, and an order's page. The return path rides in `?next=`, and `safeReturnPath` keeps only a path on this site, as for Register (ADR 0088).
- Checkout knows before the press. The bag page and the add's answer read the session from the token, unchecked, through the old `lib/data/session.ts`, and `checkoutPath` points both Checkouts and the drawer's at the checkout or at Sign in. The token's signature is checked on every call to Medusa, so a forged token opens nothing. It only points Checkout at the checkout.
- Sign in's Server Function moves from `lib/actions/account.ts` to `lib/actions/password.ts`, as in the old store, since Forgot and Reset join it in slice 53. It lowercases the email and keeps it in a one-hour `ak_email` cookie, never the password. It refuses an empty or overlong field before any call, in the same words as a wrong password. A refusal goes back to Sign in by its key, with the page to return to. A sign-in keeps the session, moves the open cart to the customer, drops the typed email, and returns to `next`.
- Medusa answers a wrong password and an unknown email with one 401, "Invalid email or password". The storefront reads those words, or the store's `invalid_credentials` code once the backend's route answers it (lesson 88), as one refusal. The page says "That email and password don't match. Try again, or set a new password." under the password. Any other failure is reported and says Sign in failed.
- Medusa gives a token that names no customer to a Register that stopped halfway, and to an Admin user's email signed in as a shopper. Sign in keeps no session for it and says the account was never finished. It makes no account, so an Admin user's sign-in never gains a shopper's account. Lesson 88 answers the Admin's email in its own words, chosen by the owner on 8 December 2026.
- The page splits as the old store's: `components/auth/sign-in-page.tsx` reads the address and the cookie on the server, and `components/auth/sign-in-form.tsx` is an island. The island keeps the email and shows the connection notice when a press gets no answer, as the buy row and the bag's lines do. Every refusal still works without a script.
- Reached from Checkout, the page heads "Sign in to check out" with "Your bag is still here.", and Create an account is a full-width outline button under Sign in. The plain page keeps "New here? Create an account" as a link. The owner chose this on 8 December 2026, from the old store's open Issue 406.
- The email field says `autocomplete="username"`, as Register's does and as password managers read it. The old page test's case that pins `autoComplete="email"` waits for Google (slice 54), which decides it.
- The old `password.test.ts`, `password-pages.test.tsx` and `session.test.ts` come whole. Forgot, Reset and Change password wait for slice 53, and Google and Instagram's line for slice 54. The pages for Forgot and Reset don't exist, so their imports are left out and the waiting cases name them under the slice. The old `auth-return-path.test.ts` runs its two Sign in cases, and the bag page's and the add's Checkout cases run. Register's old test gets back its stub of `lib/sign-in`.

## Considered options

- Carry the way back in `?next=`, as the old store. Chosen.
- Keep the way back in a cookie. Rejected: a second tab would share it, and the address already shows where Sign in returns.
- Ask Medusa for the customer before drawing Checkout. Rejected: one more call on every bag page, for a link the checkout checks again anyway.
- Make the account at sign-in for a token that names no customer, as the old store. Rejected: an Admin user's email would gain a shopper's account on the same sign-in.

## Consequences

- A shopper who signs in from Checkout lands on the checkout with the bag, and their cart is theirs at once.
- The typed email stays in the browser for an hour after a refused sign-in, or until a sign-in or Sign out drops it. At Back the form holds the email without the refusal, and never the password (ADR 0095).
- A token that has run out still reads as signed out on the day it ends. A token Medusa refuses earlier, after a password reset, waits for lesson 89.
