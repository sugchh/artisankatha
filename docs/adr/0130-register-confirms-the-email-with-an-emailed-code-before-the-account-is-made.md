---
status: accepted
---

# Register confirms the email with an emailed code before the account is made

Slice 51's return in round 3 (ADR 0088 and ADR 0089 left the code for it). Register made the account at once, so anyone could make an account for an email they don't read, and keep it from its owner. The old store sent a six-digit code first, and made the account only once the code came back. The owner chose on 16 December 2026: the old store's own code, sent straight through SES.

## What happens

- Register checks the form as before, then Medusa's register makes the sign-in and answers a token that names no account. The storefront keeps that token and the time in the registration cookie (`ak_register`, ADR 0088) and asks for a code at `POST /auth/verification/request`, Medusa's own route. Then it goes to `/register/confirm`, "Check your email".
- The code step says where the code went and that it works for 10 minutes, and takes it in one field (`inputMode="numeric"`, `autoComplete="one-time-code"`, six digits, set as DESIGN.md sets digits). Under it, one still line: "You can ask for a new code in a minute.", until Send a new code takes its place once the minute is up. Nothing ticks: the owner kept DESIGN.md's rule that the payment hold is the site's only clock, where the old store counted the seconds. "Change the email" goes back to Register, filled in.
- Confirm email posts the code to `POST /auth/verification/confirm`. A code that is wrong, has expired or took its five tries comes back under the field: "That code is wrong or has expired. Check the email, or ask for a new code." The right one makes the account at `POST /store/customers`, then Medusa's refresh trades the token for one that names it, the shopper is signed in, the bag moves to the account, and the browser returns to where Register started.
- `medusa-config.ts` sets `authVerificationsPerActor` for a shopper's password sign-in, so Medusa itself names no account in a sign-in's token until the code is confirmed. Admin is never asked for one.

## The code

- `src/modules/email-otp` is a verification provider of Medusa's auth module, the old store's, on SES's client where the old one had its transport (ADR 0127). The rules are the shared `EMAIL_CODE`: six digits from `crypto.randomInt`, its first never 0; 10 minutes; five tries; a minute between codes and five an hour for one sign-in. Each sign-in's calls take their turn under a Postgres advisory lock.
- The database keeps only an HMAC-SHA256 of the code under `OTP_HASH_SECRET`, a new setting of 32 characters or more, so a copy of the database can't be read for a live code; a check compares in constant time. `.env.example` holds a development value marked `not-for-production`, which production refuses.
- The code goes straight to SES through the frame's sender, within 5 seconds, and never as a notification: Medusa keeps a notification's data on its row, where Admin and every backup could read it (Issue 279, item 1). A send that fails rolls the code back, and the shopper reads "We couldn't send the email just now." on the code step, where a new code can be sent. The code is never in an answer, a log line or Redis. Medusa 2.23.1's own `token` provider was the other way: a long token for a link, published on Medusa's event bus.
- Asking for a code counts against Register's rows, ten an hour for one address and for one email (ADR 0091), so registering an email again never buys its codes a new hour. Every try at a code counts against a row of its own for the email, ten an hour, whichever sign-in it registered: a new Register makes a new sign-in with five tries of its own, and so would buy more guesses at one email.
- Medusa's two code routes take the store's emailed code alone. Medusa has a `token` provider of its own, which a request without a `code_provider` would ask for, over the shopper's own code; and the store counts only the emailed code's rows as a confirmed email.
- A Refusal thrown inside Medusa's workflow, as the code's own limits are, reaches the error handler as a plain copy of itself. The handler reads its details from any error, so a minute's wait still comes back in Retry-After.

## The account

- `POST /store/customers` is the store's own route at Medusa's path, behind Medusa's own middlewares there. It makes the account only once the sign-in's code is confirmed (`verification_required` before that, 403), with the email the sign-in registered, never the body's, and Register's names. It never makes a shopper's account on the Admin's sign-in (ADR 0093). A guest record of the same email from before the account stays as it is beside it. Asked again once the account exists, it answers that account, so a Confirm whose token swap failed can be pressed again.
- Medusa's token refresh renews a registration's token only once its account exists: before that, it would answer the code's own row.
- A registration nobody confirmed holds its email no more. Register replaces it: the next Register of that email deletes the unconfirmed sign-in and its code, whatever password comes, so nobody keeps someone else's email unconfirmed. ADR 0089 let Medusa finish it with the same password and answered its own 401 to another; that answer is gone. A sign-in with an account, the Admin's, or a confirmed code holds its email for good, and Register answers it `account_exists`, as before: the owner chose to keep saying so (Issue 46 item 3 stays open). The check and the deletion run under a lock on the email, as the account's route does.
- Every account made before this lesson has no code row, and Medusa's own check would refuse its token a name, locking it out. So Sign in's route gives a sign-in that already names a shopper's account its token without that check: an account is made only once a code is confirmed, or was made before Register asked for one. The check still holds every sign-in without an account.
- A sign-in whose code was confirmed but whose account was never made, such as a browser closed between the two, signs in on Sign in: the storefront makes the account with no names, then the session. One whose code waits gets Sign in's "You haven't finished creating this account. Create an account again with this email to get a new code."
- A refusal's body says why beside its code: a code's reason (`no_code`, `attempts`, `expired`, `wrong_code`) and how a held email signs in (`sign_in: "password"`), as the old store's did. The seconds to wait stay in Retry-After (ADR 0091).

## The old tests

- Brought whole and running: `email-otp/__tests__/service.unit.spec.ts`, with SES's client in place of the transport and `Date.now` in place of the old clock.
- `app/register/page.test.tsx`'s code step case reads the still line where it read the seconds.
- Running now: Register's waiting cases in `http/account-register.spec.ts` and the code's in `http/account-password.spec.ts`, reading the code from the fake SES where they read Mailpit, and `lib/register.test.ts`, `lib/register-form.test.ts`, `lib/actions/register.test.ts` and the code step's cases of `app/register/page.test.tsx`.
- Still waiting: the cases that send the security check's token (slice 55) or read Google (slice 54). The store's own cases hold the same steps without them meanwhile.
- `helpers/shopper.ts`, `tests/e2e/ci-shopper.ts` and `tests/lhci/session.cjs` make their accounts through the code, read from the fake SES. The speed run starts the fakes too.

## Consequences

- Registering takes one more step: the shopper reads an email in the middle of checkout. The code step keeps the bag and the way back.
- A code sent through SES's sandbox reaches a verified address only, until the store has production access on replacement day (ADR 0127).
- `OTP_HASH_SECRET` is one more secret for production's settings.
