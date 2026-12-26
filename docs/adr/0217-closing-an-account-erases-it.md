---
status: accepted
---

# Closing an account erases it

Admin's Delete on a customer only marked Medusa's row as deleted. The name, the email, the mobile number and the addresses stayed in the database, one of two ways to sign in stayed too, and a browser that was signed in went on opening orders. On 26 December 2026 the owner asked for a closed account's details to be erased. Orders and invoices stay for their eight years.

## One press

- **Admin's own Delete closes the account**, after Admin's own question, which asks the operator to type the shopper's email. `DELETE /admin/customers/:id` is the store's own route at Medusa's path. It is the one route of Medusa's that deletes a customer, and a case reads Medusa's own files to hold that after an upgrade.
- **It is for good.** Nothing of it is undone when a later part fails. The customer goes last, so Admin shows it until all the rest is gone, and the next press of Delete finishes one that stopped halfway. Two presses at once take turns, and the second finds nothing left to do.
- **It takes everything under the email that the operator typed**: the account, a registration or a Google sign-in of that email that nobody finished, and the guests' records of it. A guest's record can be deleted by itself, and that leaves the account of the same email alone.
- **An account that Medusa's own Delete had marked as deleted before this** goes with the account that its email made since, or by the same route, asked by its id. Admin shows no such account. The one account of an email that stands never goes with another.

## What becomes of each thing

Found on 26 December 2026 by reading Medusa's code, and by looking for one shopper's details in every table and every Redis key of a running store.

| Where                                                                               | What it says of the shopper                                                 | Once the account is closed                                                                                              |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| The customer, its saved addresses and its groups                                    | name, email, mobile number, addresses                                       | erased                                                                                                                  |
| Both sign-ins, by password and with Google                                          | email, scrambled password; Google's name, email, photo's address and number | erased                                                                                                                  |
| The emailed codes and the password links of those sign-ins                          | email                                                                       | erased                                                                                                                  |
| A registration, or a sign-in with Google, that nobody finished under the same email | the same as a sign-in                                                       | erased                                                                                                                  |
| Guests' records of the same email                                                   | name, email, address                                                        | erased                                                                                                                  |
| Every bag, those that became orders too                                             | email, name, mobile number, address                                         | erased; the bag stays with its pieces and Medusa's id of the customer that was                                          |
| Addresses that a bag had before and that Medusa leaves behind                       | name, mobile number, address                                                | erased, whoever typed them                                                                                              |
| The copy of the email that Google joined the account                                | email, first name                                                           | erased                                                                                                                  |
| Orders, their addresses, their changes, their parcels and their returns             | name, email, mobile number, address                                         | kept eight years, for tax records                                                                                       |
| Invoices and credit notes                                                           | name, mobile number, address                                                | kept eight years, for tax records                                                                                       |
| Payments, refunds and payment attempts                                              | Razorpay's ids, the amounts and the way to pay                              | kept eight years with the orders; they name nobody. A cash attempt has the number in one hash with all that was ordered |
| The copies of the emails about orders and refunds, and of the operator's alerts     | email, first name, address                                                  | kept eight years with the orders                                                                                        |
| Medusa's count of a promotion that the operator limits by email                     | email                                                                       | kept with the promotion; the order that used it holds the same email                                                    |
| The row of the closed account                                                       | an id and a date; for a time a keyed hash of the mailbox                    | made by the close (below)                                                                                               |
| Medusa's trace of how an order was made                                             | all that the bag said                                                       | goes by itself, three days after the order                                                                              |
| The tries at signing in, registering and codes, in Redis                            | the email, hashed                                                           | go by themselves, within an hour                                                                                        |
| What the operator was told of a limit, in Redis                                     | the customer's id                                                           | goes by itself, within a week                                                                                           |
| A message of Razorpay's that the store couldn't handle, in Redis                    | the email, the number or the UPI ID that the shopper paid with              | goes by itself, after a week (ADR 0164)                                                                                 |
| The link in an order's email                                                        | opens that order                                                            | works for the 7 days from its email, as ever (ADR 0145)                                                                 |
| The server's log and Sentry's reports                                               | the IP address in the log; ids in both                                      | go by themselves (ADRs 0147 and 0150)                                                                                   |
| The backups                                                                         | everything, as it was that night                                            | go by themselves: 30 days, and eight years for each month's first (ADR 0149)                                            |
| Razorpay, Shiprocket and its couriers, Amazon                                       | what each was given for a payment, a parcel or an email                     | stays with them. The store makes no customer at Razorpay, so there is none to delete                                    |
| A list that Admin exported                                                          | what the list has                                                           | goes by itself within an hour (ADR 0214)                                                                                |
| The support inbox, WhatsApp, and an export that the operator saved                  | what was written, and what the file has                                     | the operator deletes it by hand (`deploy/README.md`)                                                                    |

- **Medusa leaves an address behind each time a bag gets another one** (2.23.1). No bag names the old row and nobody can read it, and nothing on it says whose it was. So every close deletes all of them.

## What an order needs

- **An order stays whole.** It arrives, is cancelled, is taken back and is refunded, and Admin's page for it reads as before. Admin's list of orders shows a dash as its customer, since Medusa reads the name there from the customer.
- **Its emails go on, to the email that the order itself holds**, and greet nobody by name. While the account was open they went to the account's own email (ADR 0139). An order whose email came from its bag and isn't the account's gets the account's own as the account closes. An email that the operator put on the order in Admin stays, and is the one that counts. The follow-up job goes by the same rule (ADR 0168).
- An order whose guest's record was deleted has nobody to write to, as before.
- **A piece that the operator adds to such an order in Admin** makes a guest's record of the email that the order holds: Medusa looks for a customer of that email as it prices the piece, and makes one when there is none (2.23.1). Nothing goes by that record. Delete on it erases it, as any guest's.

## A payment that isn't over

- **An account with such a payment isn't closed, and Admin says why.** It is one that is open or being checked, one that ran out unpaid and could still arrive, or one that made no order and is going back, or couldn't go back yet. Only the account says whose such a payment is.
- **One that ran out unpaid keeps the account for about a day**, until the store has asked Razorpay and found no payment, or for the 72 hours of its window when a try to pay failed (ADR 0138). A refund that failed keeps it for the 30 days that the operator is told of it (ADR 0200).
- **A payment that comes even after that goes back** by the last look at its attempt (ADR 0190), which needs nothing of the shopper. No email tells of it, since the store has no address any more.
- **A press of Pay and a Delete at the same moment take turns** under the lock of the mailbox (ADR 0210). Either the press has its attempt, and the account stays, or the press finds the account closed and starts nothing.

## The session

- **A session is over once its sign-in is gone.** The check that every Store route makes of a token (ADR 0131) reads that sign-in already. It now refuses a token whose sign-in is gone or names another account, with 401, and no request costs a read more. The storefront then drops the session (ADR 0094). A session whose customer is on no database any more ends the same way.
- **What was the shopper's asks for the sign-in**: the account, an order, the checkout and a bag with a cookie, and each press on them. **What needs nobody goes on**: a piece's page and the header read as for any visitor, and report no failure. Until now such a page showed the error page while the browser kept the session, also after a new password.

## What stays for the payment limits

- **A closed account leaves one row**, in the store's own `closed_account`: Medusa's id of the customer that was, and when it was closed. Its orders have that id too, and it names nobody. By it the store knows that their emails still go.
- **While the account holds something that the limits count, the row has a keyed hash of its mailbox** (ADRs 0195 and 0210): a payment of the last day that went back, a cash order on its way, or, for the operator alone, a cash parcel that came back in the last 90 days. They go on counting for that mailbox, for as long as they would have. `limit_reached` calls the account closed.
- **The hash goes when nothing counts any more**, a day after the close for most. The follow-up job looks every five minutes. A cash order keeps it until it has arrived, came back or is cancelled.
- The hash is an HMAC-SHA256 under the key of the emailed codes (`OTP_HASH_SECRET`), so a copy of the database can't be asked whose it is. Under a new key the closed accounts count no more.
- The limits on tries go by the email's hash in Redis, whatever becomes of the account (ADR 0091).
- The group "No payment limits" went with the customer. An account that is made anew isn't in it.

## How it is built

`closeAccount` in `lib/close-account.ts` runs the workflow `close-account` under the lock of the email, which every account route takes, so nobody registers or joins Google meanwhile. Its steps write down that the account is closed, then erase the sign-ins, then see to the orders' emails, the bags and the customer. No step has an undo. `findUnsettled` in `modules/checkout/unsettled.ts` is the rule of the payments. `closed_account` is the one table of the new `accounts` module. In the storefront `lib/ended-session.ts` says what becomes of a refused session.

`close-account.spec.ts` looks for a shopper's details in every table of the store before and after, and has each part above, with a stop at each step, two presses at once, and a press of Pay in between. `closed.spec.ts` closes an account in Admin's own page while a browser is signed in.

On a store with the real Razorpay in test mode, 26 December 2026, Delete was pressed while Razorpay's window was open: Admin said why not. After the payment and its order AK-1002 it closed the account. The order stayed whole in Admin, a refund of ₹1 went at Razorpay, and its email went to the order's address. Once Delete came in the moment that Pay was under way: the press started no payment, and the shopper read Sign in.

## Considered options

- The customer kept, with its details blanked. Rejected: Admin would list a nameless customer for each closed account, and Medusa's own reads would go on taking it for an account.
- Medusa's own workflow, with the rest in its hook. Rejected: it marks the customer as deleted before anything can refuse, and brings it back when a later part fails, once details are gone.
- The bags deleted too. Rejected: the limits count by them, and an order's bag says which payment made it.
- A job that finishes a stopped Delete by itself. Rejected for now: the operator sees that the customer is still there, and a press is one that they meant.
- The orders' emails sent to nobody once the account is closed. Rejected: a shopper whose parcel is on its way would hear nothing.
- The mailbox's hash without a key. Rejected: anybody with a copy of the database could try addresses against it.

## Consequences

- A shopper who left a payment open waits about a day until the account can be closed, and the operator presses Delete again.
- After a restore, an account that was closed since the backup is back. The guide's steps close it again.
- The accounts that were deleted before this keep their details until the route is asked for each by its id.
