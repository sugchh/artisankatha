---
status: accepted
---

# Continue with Google, and a password account joined only on a Gmail address

On 17 December 2026 the store gained Continue with Google on Sign in and Register, the old store's slice 54 (its ADR-226 and ADR-227). The owner made an OAuth client in a Google Cloud project of their own, in testing mode, with the redirect URI `http://localhost:3000/login/google/callback`.

- **Medusa's own provider, by redirect.** `@medusajs/medusa/auth-google` runs for shoppers, set from `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (both or none; production needs both). `authMethodsPerActor` lets shoppers sign in with a password or Google and Admin users with a password alone, as Medusa's own default keeps them. Medusa lets a kind of account the list doesn't name use every provider, so `refuseOtherSignIns` also refuses Google for any kind but a shopper.
- **The storefront's two routes.** Continue with Google is a plain link to `/login/google`, never Next.js's Link, whose prefetch would start a sign-in, and `nofollow`. The route asks Medusa for Google's address and keeps Medusa's state in a 20-minute `__Host-` cookie, HttpOnly and Lax, beside the path to return to. `/login/google/callback` reads the cookie once, compares the state in constant time, and only then has Medusa exchange Google's code. So a sign-in finishes only in the browser that started it. No Google script and no Google font load, so the security policy and the script budgets don't change.
- **The account.** A first Google sign-in's token names no customer. The store's `POST /store/customers` makes the account from the email Google verified and the profile's names, never the body's. Then Medusa's refresh names it, as Register does. A Google sign-in comes back signed in once it has an account, so a second create with an old token is refused.
- **A password account joined only on a Gmail address.** The old store joined a Google sign-in to any password account with the same email (its ADR-226 decision 5). Google vouches for an address only when Google hosts it. For any other address, `email_verified` means Google checked it once, so someone who held the address before could join the account. The security review found it, and the store joins on `@gmail.com` and `@googlemail.com` alone, through the `join-google` workflow. That workflow names the customer in the Google sign-in and emails "You can now sign in with Google" once; if the email can't go, Medusa undoes the join. On any other address the Google sign-in is deleted and refused with `account_exists`, and Sign in says "There's already an account with this email. Sign in, or set a new password." A password sign-in whose code is confirmed but whose account isn't made refuses the same way. One nobody confirmed is deleted, as Register deletes it. The Admin's email is refused as `admin_email` whichever way in (ADR 0093).
- **Register's answer.** An email whose account no password sign-in holds was made by Google, so Register answers `account_exists` with `sign_in: "google"` and says "This email signs in with Google." The shared `customerMessage` picks those words from the detail, and `errorCodeOf` reads them back.
- **Sign in methods.** `GET /store/customers/me/sign-in-methods` lists the ways the signed-in account signs in, from every sign-in that names its customer, for Your details (lesson 121).
- **The pages.** Continue with Google comes first, then "or" between two 1px jute rules, then the email form. Neither form carries a line about age, the owner's choice: the Terms of sale say a shopper must be 18 or over to order, and that ordering confirms it. Inside Instagram's or Facebook's browser, read from the user agent on the server, a warning notice stands in Google's place. After a Google sign-in that didn't finish, the notice describes Continue with Google, which takes the focus. Google's G is drawn inline in its own colours, the one place the lint rule against colour literals stands aside.
- **Tests reach a fake Google.** Medusa's provider calls Google at fixed addresses: the token at oauth2.googleapis.com through `fetch`, and the keys at www.googleapis.com through `https.request`. The backend's HTTP tests send those two calls to `tests/fakes/google` in their own process (`helpers/google.ts`, the old helper). The browser tests' backend gets the same from `tests/e2e/stack/google.mjs`, which `backend.sh` preloads into it alone; it refuses to load in production. Round 4's Docker stack reaches the fake by name and a test certificate, as the old store's ADR-227 did. Jest's loader refuses jose, the ES module that Medusa's jwks-rsa 4 needs, so the HTTP tests hand Medusa the jwks-rsa that Node's own require loads, through `process.getBuiltinModule`.

## Old cases that change

- `password-pages.test.tsx`: Sign in's email field is expected with `autoComplete="username"`, not `"email"` (ADR 0092; modern-web-guidance's autofill-sign-in-form says the same).
- `register/page.test.tsx`: the case that offers Google expects no 18+ line, where the old page had one beside Create account (the owner's choice: the Terms of sale say it). Its `turnstile_token` field, and the refused security check of the case that says an email signs in with Google, move into slice 55's cases.
- `account-register.spec.ts`: the two cases that join Google to a password account use a Gmail address.
- `login/google/route.test.ts` and `callback/route.test.ts`: the cookie keeps no intent until Connect Google comes with Your details (slice 56, lesson 121), so the sign-in cases expect none, and the seven cases of a connect run wait for that slice.

## Considered options

- Join any verified email, as the old store did. Rejected: it lets a past holder of a non-Google address into the account.
- Join only after an emailed code or the password. Deferred: Your details' Connect Google (lesson 121) joins Google to an account signed in with its password, which covers every address.
- A provider of the store's own with the two Google addresses as settings. Rejected: it copies Medusa's exchange, which would need reading again at every Medusa update.
- No full Google sign-in in the browser tests until round 4. Rejected: the preload runs Medusa's real exchange and key check now.
- An 18+ line under Continue with Google and under Create account, as the design review proposed, or one beside Create account, as the old store had. Rejected by the owner: the age rule lives in the Terms of sale.

## Consequences

- A Workspace address that Google hosts but that isn't Gmail can't join a password account by signing in with Google. Its shopper signs in with the password, and lesson 121's Connect Google joins it.
- Medusa keeps a sign-in's state in its in-memory cache for 20 minutes, so a backend restart mid-sign-in costs a retry, and `/login/google` has no limit of its own yet (the Issue).
- `lib/in-app-browser.ts` is the store's one check for an in-app browser. Razorpay's redirect mode reads it when it comes (the old store's Issue 410). Since ADR 0212 it knows Facebook on an iPhone by the new mark too, and the checkout reads it.
