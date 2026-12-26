---
status: accepted
---

# A password field shows the password on a press

Issues 45 and 48. Sign in, Register and Reset each take a password, typed on a phone more often than not, and a mistyped one costs a refusal or, on Register and Reset, a password the shopper doesn't know they chose. The old store's field had a Show password button, and the sign-up and sign-in guides of modern-web-guidance ask for one.

## The field

- `components/auth/password-field.tsx`, an island of a few lines: the store's field with a 44 px plain icon button inside its right edge, named "Show password" whatever it shows, `aria-pressed` saying whether the password shows, and its eye crossed out while it does.
- The server draws the field hidden. Without a script it still works, only without the button.
- It empties itself as its page is left, so no password is there at Back (ADR 0095).
- Paste is allowed. Sign in's field asks for the current password, Register's and Reset's for a new one, so a password manager offers to fill or to save; Reset's form carries the account's email for it.
- DESIGN.md's Inputs gain the field's sentence, on the owner's yes of 16 December 2026.
- Sign in's form was an island already. Register and Reset stay forms drawn on the server, with this one island in them.

## The old tests

The old cases that look for the button wait with Google's (slice 54); the store's own journey in `tests/e2e/account/password.spec.ts` presses it.

## Consequences

The field's island is Register's and Reset's first script of their own.
