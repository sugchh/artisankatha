---
status: accepted
---

# Register answers each refusal under its field, and keeps what was typed for an hour

Since lesson 13 a refused Register came back empty, with one sentence above the form: "Check your name, your email and your password, then try again." or "That email already has an account." The old store puts each refusal under the field it is about, fills the names and the email in again, and checks a password against a list of common ones and the email (its ADR-229). Issue 45 asks for that here.

- The rule for a new password moves to the shared package (`auth.ts`): 8 to 128 characters, none of the 2,087 common passwords of 8 or more characters in the old store's list (SecLists, MIT licence), and not the email's part before the @ once that part has 4 characters. `passwordProblem` answers the first problem, and `PASSWORD_PROBLEMS` its words. The hint under the field states the whole rule. The backend checks the same rule in the next lesson.
- The owner chose the old store's way to fill the form in again, on 8 December 2026: a cookie, `ak_register` (`__Host-` and Secure over HTTPS, httpOnly, SameSite=Lax), that keeps the names, the email and the page to return to for an hour, never the password. The Server Function writes it before it checks anything, so whatever it answers, the form comes back filled in, and drops it once the account is made. Considered: `useActionState`, which hands the refusal and the typed values back to a form island with no cookie and nothing in the address. Rejected: the page would carry a script of its own, and the emailed code in round 3 keeps its token in this same cookie.
- A refusal goes back to Register in the address by its key alone, such as `/register?error=password_common`. `REGISTER_REFUSALS` in `lib/register-form.ts` gives each key its words and the part of the form they sit under: the names, the email, the password, or none for a failure above the form. Register keeps its own keys, so Sign in shows none of them. A key the page doesn't know says nothing.
- The page puts the sentence under its part in the field error's look (`FieldError`), marks the field `aria-invalid`, names the sentence in its `aria-describedby`, and gives it the focus as the page loads; for the names, the first one left empty, and only an empty name names the sentence. A failure that nobody refused on purpose is reported and said above the form in an error `Notice`, and the focus goes to the password, which comes back empty. The two names sit side by side while each has 9rem, so with the text enlarged they take a row each: at 200 % on a 360 px screen "First name" took two lines and the value "Asha" was cut.
- The Server Function checks the names, the email and the password in that order, so the sentence is the one nearest the top of the form. Medusa refuses an email that has an account with 401, which Register says under the email in the old store's words.
- Register returns to the page it was asked for: `?next=` on Register, kept in a hidden field and in the cookie, read through `safeReturnPath`, which keeps only a path on this site and never Sign in's or Register's own. It checks the path again after the URL parser has read it, since the parser drops dot segments and `/.//elsewhere` comes out as `//elsewhere`, another site. Without one, it returns to the account. Sign out drops the registration cookie with the session and the cart.
- Register's calls to Medusa move to `lib/register.ts`. Once the customer is made, Medusa's refresh trades the registration's token for one that names the customer, in place of a second sign-in, which checked the password a second time.
- The old `auth.test.ts` (the shared rule), `register-form.test.ts`, `auth-return-path.test.ts`, `register.test.ts`, `actions/register.test.ts` and `register-page.test.tsx` come whole. The last one sits beside the page as `app/register/page.test.tsx`, and its import names the page `RegisterForm`, the old request-time section that is the page here. Cases of the emailed code wait for slice 51's return in round 3, Google's for slice 54, the security check's for slice 55, and Sign in's way back for slice 52. The skipped bodies name stubs those slices bring, under `@ts-expect-error`. The import and stub of `lib/sign-in` are left out of the old action tests, since that module comes with the code. The old `register.spec.ts` reads the code from email and waits for round 3; a browser case of the store's own stands in.

## Considered options

- A cookie that keeps the typed values, and the refusal's key in the address. Chosen, by the owner.
- `useActionState` and a form island. Rejected, as above.
- Fill nothing in, and keep one sentence above the form. Rejected: the shopper types everything again, and a screen reader hears no field to fix.

## Consequences

- A refused registration leaves the name and the email in a cookie of this browser for at most an hour.
- The browser's own checks (`required`, `type="email"`, the lengths) still stop most forms before they post. The server's refusals show for a common password, the email inside the password, an email that has an account, and a form posted without the page.
- "Sign in, or set a new password." names a reset that comes with slice 53 in round 3, before the store opens.
- The rule's list adds about 19 KB to the server's bundle only: no page's script imports it.
