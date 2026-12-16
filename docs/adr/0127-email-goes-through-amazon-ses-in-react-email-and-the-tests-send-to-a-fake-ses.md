---
status: accepted
---

# Email goes through Amazon SES, written in React Email, and the tests send to a fake SES

Slice 50 in round 3. Resets, orders, refunds and reviews all send email, so the store needs one way to send before any of them. The old store sent through Amazon SES with templates in React Email, and in development and CI it swapped SES for a mock transport that delivered to Mailpit. This store has no Mailpit: from round 3 the store that the owner runs talks to real services from development accounts, and fakes are for the automated tests only (ADR 0118). The owner chose on 16 December 2026: a new AWS account of their own for development, their own address as the sender and the recipient, the AWS SDK with React Email, and a fake SES server beside the other fakes.

## How an email goes out

- `src/lib/send-email.ts` is the one way the backend sends: one notification on the channel `email`, with the template's name, its data, a key for that one email (`order-confirmed:<order id>`) and the record it is about. Its types hold the data to the template's.
- Medusa's Notification module keeps a row for each notification and sends nothing for a key it has sent. A key whose send failed is sent again. The old store's Medusa 2.21.1 sent it under a new id it never kept, so the old helper retired the failed row first. Medusa 2.23.1 sends it again on the failed row itself and answers with nothing, so this helper does no more than call the module. `http/email.spec.ts` holds 2.23.1 to that: if an upgrade changes it, that case fails.
- The store's provider, `src/modules/email`, renders the template from the row's data on every send, so a fixed template reaches a resend. It refuses before any call a missing row id, an unknown template, data its schema refuses, a line break in an address, which would start a header of its own, and a recipient that is not one plain address. Every log line and error carries labels only: the code, the template, the row's id and the count of recipients, never an address or SES's own words, which can quote one.
- SES's v2 API takes one `SendEmail` with simple content: From is the business record's trading name and `SES_SENDER_EMAIL`, Reply-To the business record's support email, the subject, HTML and text in UTF-8, and two message tags, the template and the row's id, which come back in a bounce. The client takes its region, key and address from the settings only: never the SDK's chain of places to look, nor its own `AWS_ENDPOINT_URL` variables, which no check reads. It keeps the SDK's standard retries (three tries, 10 s each).
- The sender talks to SES's client itself. The old store put a transport between them, so its mock could take SES's place; with the mock gone, that layer had no second user.
- `medusa-config.ts` registers the Notification module only when SES's settings are set. Setting the module replaces Medusa's default, so Admin's own notices keep Medusa's local provider for the channel `feed`.

## The packages

- `@aws-sdk/client-sesv2`, the old store's. Medusa's R2 provider already installs the SDK's core, so it adds little.
- `react-email` 6.11.19, as React Email's docs install it today: its components, `render` and `toPlainText` in one package. The old store's `@react-email/components` is deprecated on npm. The text part comes from the same HTML, so the two never drift apart.
- The backend's Jest reads `.tsx` with JSX, and `.ts` without it, so a type in angle brackets in a `.ts` file still reads as a type.

## The frame

- Every email shares `EmailLayout`: the mark at 40 px beside the wordmark, the heading, the body, a jute rule and a footer that says how to ask, from the business record. Light only, kajal on cotton, the system sans, no chalk (DESIGN.md's The Chalk Is Warmth Rule). Its colours and radii are copies of theme.css's, held to them by a test.
- The mark is the old store's PNG at 120 px, at `EMAIL_MARK_PATH` on the storefront (`public/email/mark.png`), the same mark as the store's icons. The backend points at it through `STOREFRONT_URL`, a new setting: the storefront's address as a shopper opens it, https on a public host in production.
- React Email 6 draws its rule's own grey top border after a given colour, so the layout gives the whole jute top border, and it writes `lang="en"` on the body unless told, so the body says `en-IN`.

## The settings

- `SES_REGION`, `SES_SENDER_EMAIL`, `SES_ACCESS_KEY_ID` and `SES_SECRET_ACCESS_KEY`, all four or none. The old store named them `AWS_REGION`, `AWS_SENDER_EMAIL`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, the AWS SDK's own names. A value already set in the shell wins over `.env`, so an AWS key exported for another job would replace the send-only one without a word. The `SES_` names match `S3_`'s, and no tool reads them but the store. Without them the store sends no email, which development and the tests allow; production refuses to start without them. A placeholder in the secret is refused, and `SES_SENDER_EMAIL` must be one plain address.
- `SES_API_BASE_URL` sends SES's calls to the fake. It joins `FAKE_ADDRESSES`, so production and any process in production mode refuse it.
- No `AWS_SES_MOCK_EMAILS` and no `SMTP_URL`: no mock stands in for SES.

## The fake SES

- `tests/fakes/ses` answers `POST /ses/v2/email/outbound-emails` as SES's API reference writes it. It refuses a request not signed for SES, more than one recipient, no subject, and a tag SES would refuse, and refuses an address whose name starts with "unverified" as the sandbox refuses an address nobody verified. It keeps what it takes, and `GET /ses/sent?to=` lists it, as a test read Mailpit.
- The backend's HTTP tests start the fakes once in Jest's global setup and pass their address on to each worker. Their setup gives SES made-up settings, so no test meets a key in a developer's `.env`. `tests/e2e/stack/backend.sh` points the browser tests' and the speed budget's backend at the fake SES the same way.
- `tests/fakes/server.mjs` no longer awaits at its top: Jest loads it with `require()`, which refuses a module that does.

## The old tests

- Brought whole: `theme.unit.spec.ts`.
- Brought with React Email's new package name: `layout.unit.spec.tsx`. Its snapshot is new, since React Email 6 writes different markup around the same frame: the container's padding on its cell, the body's table, and a title from the preheader.
- `sender.unit.spec.tsx` keeps its cases on SES, and hands the sender the stand-in client and the sender's address where it built a transport. Its cases for the mock transport are gone, and so is "sets no Reply-To while the support email is a placeholder": the business record holds no placeholder (ADR 0125). A case of the store's own refuses a recipient that is not one plain address.
- `transport.unit.spec.tsx` becomes `transport.unit.spec.ts`: its case for the mock is gone, its case for the client reads the client alone and turns the SDK's endpoint variables off, and a case of the store's own sends to the fake's address.
- `http/email.spec.ts` reads the fake SES in place of Mailpit and sends the email check in place of a template of its own. Its case pinning 2.21.1 becomes the 2.23.1 case above, and it gains a case for an address SES refuses and one for the email check script.
- `env.unit.spec.ts`: its three slice 50 cases run, without the mock and with the `SES_` names; the waiting cases of slices 76 and 79 that read the mock or the `AWS_` names read the new settings instead.
- `lib/send-email.unit.spec.ts` waits for slice 79: both its cases are Sentry's report of a send that fails on the event bus's last try.

## The email check

`npx medusa exec ./src/scripts/email-check.ts` sends the email check to `SES_SENDER_EMAIL`, or to the one address given after `--`. It is the owner's proof that SES works, on the Mac now and on the server on replacement day.

## Consequences

- In SES's sandbox an email reaches a verified address only, 200 a day. Production access is asked for with the store's domain, on replacement day.
- An email that SES sends From a Gmail address carries no signature of gmail.com's, only SES's own, so Gmail may file it as spam. The store's domain, verified in SES with its DKIM records, ends that on replacement day.
- On the Mac `STOREFRONT_URL` is localhost, which a mail app can't reach, so the mark doesn't show in a real inbox until the store has its address. The wordmark beside it still names the store.
- `react-email` brings its preview tool's packages with it into the backend's install, about 60 packages, none with an advisory, and none loaded as the backend runs. Its `Markdown` component writes HTML it doesn't clean, so no template passes data into it.
- A notification's row keeps its address and its data, and Admin's notifications route can read them. That is safe for the email check, and not for a password reset's token: lesson 118 keeps the token out of the row, as the old store kept its emailed code out.
