---
status: accepted
---

# Events, workflows and locks live in Redis, and a job finishes an order's follow-ups

Issue 10, in round 4. Medusa keeps its events, its workflows' state and its locks in the backend's memory unless it is told otherwise (ADR 0002). A restart forgets them, and every release restarts the backend. An order's emails, its credit notes and its cash recorded as paid all start from an event, so a release a second after an order can lose them, and nothing says so. An email that fails is never tried again.

Moving the three into Redis fixes most of that. It leaves two gaps, which this record closes too: an order whose event was never announced, and an email the backend was sending when it died.

The owner chose what follows on 22 December 2026, in two rounds of questions. It has to be live before ordering opens.

## In Redis

- Medusa's own three modules replace its in-memory ones: `event-bus-redis`, `workflow-engine-redis` and `locking` with `locking-redis`. They are in Medusa's packages already, so no dependency is added. They use the Redis the store has, which saves to disk and evicts nothing (ADR 0146).
- The setup is the same on the server, on the Mac and in the tests, so the tests check what production runs. `medusa build` still opens nothing (ADR 0021).
- Up to 10 events run at once. Medusa's default is one at a time, and an email that waits for Amazon would hold up a payment's webhook behind it. In memory they all ran at once.
- An event that failed for good leaves Redis after a week, or once 1,000 newer ones have failed. Medusa's default keeps each for ever, and a delivery from Razorpay can hold a buyer's email and phone.
- A script such as `issue-invoice` runs as a process of its own. It now meets the server's locks, and the server runs the events it emits.

## Trying again

- A subscriber that fails is tried 8 times in all. The wait starts at a minute and doubles, so the last try comes about 2 hours after the event. Only the subscribers that failed run again. The old store tried 5 times in 15 minutes.
- Medusa's route gives Razorpay's deliveries 3 tries of their own. The reconciler finishes what they miss (ADR 0138).
- Sentry hears of the last try alone, for the emails, the credit notes and the cash payments alike. ADR 0150 left this for the Redis event bus. Medusa doesn't tell a subscriber which try it is on, so the store reads it from the time the event was published, as the old store did (its ADR-221).

## An email the backend was sending when it died

- Medusa writes an email's row as `pending`, sends it, then writes `success` or `failure`. It sends a key again only when its row says `failure`. A backend that dies in between leaves `pending`, and every later try skips the email and reports that all went well.
- Each email is now sent under a lock on its key. A `pending` row found under that lock belongs to a send that died, so the email is sent again.
- Nobody can tell whether Amazon took the first one, so a buyer may get the same email twice. The owner prefers that to none.

## The follow-up job

An order's **follow-ups** are what the store owes once something happens to it: its emails, the operator's alert, its credit notes, and its cash recorded as paid. `CONTEXT.md` has the word.

Medusa saves an order first and announces it only when the whole workflow has ended, with a call to Razorpay in between. A backend that dies in that time leaves an order that no event ever names, and Redis can't know. So a job looks for what is owed and does it.

- It runs every 5 minutes, one run at a time, and looks back 3 days from each thing that happened: placed, shipped, delivered, cancelled, refunded or returned. The reconciler has the same 3 days.
- An email with no row, or left `pending`, is sent once it is 10 minutes late.
- A failed email, a credit note and a cash payment wait 3 hours, until the event's own tries are over. A missing credit note or cash payment leaves no trace that tells "never announced" from "being tried again". From then on the job tries them once an hour until the 3 days end, and reports each failure.
- It covers the confirmation, the alert, the shipped, cancelled and refund emails, the email about a payment that couldn't become an order, the credit notes and cancelled invoices, and a delivered order's cash.
- It does each through the function its subscriber calls. Each of those does nothing twice.
- It never sends the shipped email of an order the operator marked as shipped by hand. Admin can say "don't notify" there, and Medusa stores that nowhere. A parcel that a courier's scan moved has the scan on its shipment, and is covered.
- It follows only an order that its payment attempt names, so a leftover copy (below) sends nothing.

## Half-made orders

- Medusa also makes the order before it records the payment. A backend that dies in between leaves an order that shows no payment while Razorpay holds the money. One that dies a moment earlier leaves an order its cart doesn't know, and the next settle makes a second.
- The job reports both to Sentry by the order's id, once an hour, and changes nothing. The operator and an agent repair it by hand. It should be very rare, and code that changes payment records by itself is the greater risk.
- An order with no payment sends no confirmation until it is repaired, since the email says how it was paid. The job then sends it, within the 3 days.

## Stopping

The backend gets 1 minute to stop, not Docker's 10 seconds. With Redis, Medusa finishes the events it is running before it exits, and one email can take about 35 seconds. A release takes longer only while something runs, and the shop is away for that time too.

## Tests

- A backend test starts a real second backend, kills it, starts it again and reads the fake Amazon's inbox: stopped as a release stops it, killed in the middle of an email, and killed with an event waiting. One email comes each time.
- A lost announcement, a half-made order and the job's times are tested in the process, on Postgres and Redis.
- Each Jest worker has a Redis database of its own already (ADR 0028). Each test file now starts with it empty, since an event left waiting by one file would run in the next.
- The old second case of `send-email.unit.spec.ts`, which waited for this (ADR 0150), comes in.
- The build measures two things before and after, and its pull request gives them: how long placing an order takes, and how long the check's backend jobs take. The kill test should add 1 to 2 minutes to jobs that take about 9 and may take 25.

## Tried first

On the owner's Mac on 22 December 2026, on a scratch copy of commit `2c111b9` with Medusa 2.23.1. A stand-in for Amazon held its answers. Redis looked for a dead backend's events every 5 seconds, not its usual 30, to keep the trial short.

- The Redis workflow engine has migrations of its own. They ran over the table the in-memory one had made, and kept its rows.

| The backend stops                      | In memory               | In Redis, with nothing else                            |
| -------------------------------------- | ----------------------- | ------------------------------------------------------ |
| As a release stops it, email under way | Lost, its row `pending` | Sent: the backend waited 5 seconds for it              |
| As a release stops it, event waiting   | Lost                    | Sent after the start                                   |
| Killed, event waiting                  | Not tried               | Sent after the start                                   |
| Killed, email under way                | Not tried               | Never sent: the next try skipped the row and said done |

## Considered options

- Redis alone, as Issue 10 says. Rejected: it leaves the two gaps, and each costs a buyer who has paid their email.
- The job alone, with everything in memory. Rejected: a script and the server still couldn't see each other's locks, and two backends could never run side by side.
- Medusa's in-memory modules in the tests and on the Mac. Rejected: the tests would check another setup than production's.
- The old store's 5 tries in 15 minutes. Rejected: Amazon can be away for longer, and the operator would write those emails by hand.
- A job that also repairs a half-made order. Rejected: above.
- Running the old and the new backend side by side at a release (ADR 0153), in the same change. Rejected for now: it changes the deploy as well, and a fault would be hard to place. It comes next. Nothing here stands in its way.

## Consequences

- A backend that dies holding a lock leaves it in Redis until its time is up, 2 minutes at most. A shopper who pays again for the same bag in that time may be told to try again. A restart used to free it.
- An order can't be placed while Redis is away. Starting a payment already needed it, for its limit on tries. One under way when Redis goes waits for it to come back.
- Redis isn't in the backup. A restore empties it (ADR 0149), and the job then does what the restored orders still owe. An email sent after the dump was taken may go twice.
- Two backends on one Redis database share their events. Two worktrees that both run `npm run dev` do, so either may send the other's emails.
- The operator hears of an email that keeps failing after about 2 hours, not at once.
- It answers Issue 10, Issue 312's item 10, Issue 308's item 2, Issue 299's item 3, and Issue 295's and Issue 297's lines on locks and on failed emails. ADRs 0051, 0100, 0103, 0122, 0138, 0139, 0140, 0141, 0143, 0144 and 0150 speak of the in-memory modules as they were. This record replaces those lines.
