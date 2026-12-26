---
status: accepted
---

# Each app reports its failures to Sentry, with nothing about the shopper

Slice 79 in round 3: lesson 135. The store is live, and until this lesson a failure was a line in the server's log, which nobody reads. The backend wrote fixed labels for the operator (`refund_failed`, `settle_failed`, `courier_event_failed`, `tax_correction_failed`) "until Sentry". This brings Sentry from the old store (its ADRs 0123, 0128 and 0208), which emails the operator.

## What is reported

- **The backend** (`lib/report.ts`) reports each failure the operator acts on through one function, `reportFailure`: one log line, and one error in Sentry. Both carry a fixed label and the record's ids, so the operator finds the attempt, the order or the parcel from either. The log line ends with `cause=` in words that are safe in a log (ADR 0144). Sentry gets the error itself, with its stack.
- It also reports an error that Medusa answers with a 5xx, by the method, the route's pattern and the status; an email that isn't sent, by its template and the record it is about; and the first uncaught exception of a process, which Medusa logs and survives. A refusal the store chose, or a 4xx, is never reported.
- Three silences of the old store end here. Razorpay refusing or failing an order at Pay (`razorpay_start_failed`, the old Issue 361): the shopper reads "try again later", and nothing else said that nobody could pay. A cash payment that isn't captured at delivery (`cod_capture_failed`, the old Issue 366). And a code or a password link that isn't emailed: nobody can register while SES is down.
- **The storefront** reports what `reportFailure` already logged, and each error Next.js meets while it answers a request (`onRequestError` in `instrumentation.ts`).
- A workflow rejects with a plain copy of its error. The copy is kept whole on its way to Sentry, so the report names the line that failed, and an error that two places report goes once.
- Nothing runs in a shopper's browser. An error in the browser's own code stays unseen, as in the old store: Sentry's browser code would weigh on every page, and it would report from the shopper's device.

## Nothing about the shopper

- The SDK collects the visitor's IP address, the cookies, the headers, the body and the query string by default since its version 11. Every one of those is off, and so are its default integrations. An event holds the error, its stack, the tags, the commit, `APP_ENV` and the container's name, and from a page its path, with no query.
- Every event then passes one scrubber, `scrubForSentry` in the shared package. It drops each key that names an address, an email, a phone or a PIN code, and whatever the SDK adds of a rejected object. Inside every string it takes out an order link's token, a password link's token, a shopper's session, the password in a database's address, an email in any script and an Indian mobile number, with a space or a dash in it too, as the store's own pages write one.
- It also takes out a database error's query. MikroORM writes every value into the query it puts in an error's message, so a failed insert of an address would have sent the shopper's name and street, which no other rule knows. The old store's scrubber left it in.
- A name in an error's words can still get through. The privacy page says so when it comes (slice 78).

## Enough of Sentry's free plan left

The plan takes 5,000 errors a month and drops the rest, so a flood would leave a failed refund unheard until the next month. Limits stand in each server, and the log keeps every failure. The numbers and the lists of labels are in one place, `packages/shared/src/sentry.ts`, by who can set a failure off:

- **The store's own work** (`STORE_LABELS`): money that is stuck, and whatever else only a job, the courier, Razorpay or the operator sets off. Each record has a count of its own, so no other failure hides it, and neither does the same one of another order. The job tries most of these again every hour, so Sentry hears the same words of a record twice a day, and of one record 6 times at the most.
- **A shopper's two** (`SHOPPER_LABELS`): an account at its limit (ADR 0195), and Pay while Razorpay is down. Each is heard of 12 times a day, whichever account it is.
- **All the rest**: a page's or a route's own error, and what the storefront reports under a label. A visitor can set these off at will: the security review sent requests that no page sends, and used up a month in seven hours. A server sends 60 of them a day in all, and at most 12 of one kind in an hour. Twelve still sets off the operator's alert for an issue that passes ten in an hour.

So what somebody outside can set off comes to 4,650 in a month of 31 days at the most, 6 a day of a code that can't go to the address they typed among them, and leaves 350 for the store's own. A new label of the backend's has to be put under one of the first two: its type is made from them. The storefront's `checkout_confirm_failed` is under the first, since a payment may be waiting behind it. A confirm that the backend refused for what the browser sent isn't reported at all: a session that ended, one confirm too many, an attempt that isn't the shopper's, or fields that Razorpay didn't sign. The last two are known by the backend's words, which both apps read from the shared package. Any other refusal is the store's own fault, and is reported like a backend that doesn't answer.

## A stack that names the store's own files

- `next build` shortens the server's code to files of one line, and a report said `_1ufv2fl1vzbo7._.js:1:935`. It now writes source maps (`serverSourceMaps`), the storefront's image keeps them beside the server, and Node.js reads them once Sentry starts, so the same report says `src/lib/data/order.ts:52`. The storefront's image grows from 292 to 336 MB with the maps and the SDK, and the backend's from 832 to 906 MB. A browser gets none, and Sentry is sent none, so the deploy needs no token of Sentry's. `medusa build` writes its maps into its files already.
- Next.js hides an error that leaves a `"use cache"` function: the caller gets another one with no cause and no stack, so every failed read of the catalogue would have been one same empty issue. The two share a digest, and Next.js keeps a digest an error has already. So `readStore` gives a failed read a digest and keeps it for a moment, and both `reportFailure` and the error hook find the error itself (`lib/hidden-errors.ts`).

## How it runs

- `@sentry/node` 11.27.0 in the backend and `@sentry/nextjs` 11.27.0 on the storefront's server. One file in each app imports its SDK (`lib/sentry.ts`), and both start with `sentryServerOptions` from the shared package: no tracing, no logs, no replay.
- Each app has a project in Sentry and a DSN of its own, `SENTRY_DSN`. Compose reads them from the `.env` as `SENTRY_DSN_BACKEND` and `SENTRY_DSN_STOREFRONT`. Production needs both. Everywhere else an app without one only logs, and never loads the SDK on the storefront.
- A DSN isn't a secret to Sentry: whoever holds one can send errors and read none. `settings.sh` still hides it as you paste it, since a stranger with it could use up the month.
- The owner's production organisation is the old store's, kept in the EU, with its two alerts over every project: "A new or returning issue", and "An issue spikes", past ten events in an hour. An issue is resolved by hand once it is dealt with, so the same failure later emails again. What is told once a day until somebody acts has a new issue each day, for each record, so that each report emails (ADRs 0200, 0206 and 0211).
- `error-check`, a script beside `email-check`, sends one error on purpose, since an alarm nobody has heard is no alarm. `deploy/README.md` has the storefront's: the backend held still for ten seconds. Stopping the database doesn't do for the backend, which waits for it a whole minute before it fails.
- `npm run dev` has no DSN. The store in Docker on the Mac reports to the development organisation.

## Tests

- Brought from the old store: `sentry.test.ts`, `sentry.unit.spec.ts`, `report.unit.spec.ts`, `send-email.unit.spec.ts`, `errors.unit.spec.ts`, `instrumentation.test.ts`, `report.test.ts` with its Sentry half, and the waiting `slice 79` cases of both settings files. Changed where they pin the old code: the backend has one report function where the old store had three; the log line carries the cause; `beforeSend` also keeps the hourly limit; a refusal is the class `Refusal`; and `.env.example` sends no service to a fake.
- The old second case of `send-email.unit.spec.ts`, a failure that the event bus tries again, isn't here. Medusa's local event bus never tries again, so each failure is the last. It comes with the Redis event bus (Issue 10), and so does reporting the last try alone.
- The three HTTP suites that read failures from the log read Sentry's report beside it.
- The old store's Issue 342 is answered: the two tests that load the storefront's SDK load it before their cases, under a limit of its own.
- The store's own: a fake Sentry (`tests/fakes/sentry`), so no test sends an error to Sentry, and `checkout/error-reports.spec.ts`, where a payment that stops halfway, and an order the database refuses to read, travel through both apps as they are built and their real SDKs. The second one found that the scrubber left a long query in.

## Considered options

- Uploading source maps to Sentry, as its docs ask. Rejected: it needs a token of Sentry's where the images are built, and a step that can fail the deploy, for what Node.js does by itself.
- Sentry's default integrations and tracing. Rejected: they record each console line and request, which is the shopper's data this store leaves out, and the plan's quota.
- A limit set in Sentry for each key. Rejected for now: it counts what arrives, with no difference between kinds, so an outage would use up the hour of a refund that fails.
- Sentry from `npm run dev` too. Rejected: an error while you write code is already on the screen.
