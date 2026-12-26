---
status: accepted
---

# The limits let a crowd pay, count one mailbox once, and end every hold

## A crowd pays from one address

Many Indian shoppers share one address through their mobile carrier (ADR 0091). On 25 December 2026 the owner decided that such an address has room for the crowd of a busy day: a shopper's Pay is theirs, whoever else is paying beside them.

| What the backend counts                                       | One address, in 10 minutes |
| ------------------------------------------------------------- | -------------------------- |
| Presses of Pay or Place order                                 | 300                        |
| Confirms of a payment                                         | 600                        |
| Reads of an attempt, as the payment-confirming page asks them | 2,400                      |

- **The three go together.** Whoever presses Pay comes to the confirm next, and then to the page that waits for the payment. That page reads its attempt 21 times in its minute (ADR 0138), so an address has room for about a hundred of them in ten minutes.
- **What one shopper may do is counted by their bag, their attempt and their account or its mailbox**, whatever address they come from: ten presses for a bag and 20 confirms for an attempt in ten minutes (ADRs 0091 and 0100), and what they may hold, order in cash and get back (ADRs 0137 and 0195, and the next section).
- The other limits of an address stay too: the delivery check, Sign in, Register and Connect Google. So do the ten minutes, and the words of a refusal.

`crowd.spec.ts` has 20 shoppers behind one address on the booted backend: each presses Pay five times, asks five times for the payment to be confirmed, and asks all that the payment-confirming page does in its minute. Every request is answered, and each shopper's five presses share the one attempt that holds their piece.

Considered: more presses of Pay alone. Rejected, since the same crowd meets the other two next.

## One mailbox has one set of limits

The payment limits of ADR 0195 are for one shopper. On 25 December 2026 the owner agreed to count a shopper by their mailbox: every account whose own email reaches the same mailbox shares one set.

- **Which accounts those are.** Two emails reach one mailbox when they are the same in lower case and without the part from the first `+` on. At Gmail the dots in the name don't count either, and googlemail.com is Gmail's other name. Anywhere else a dot makes another mailbox, since most hosts read it so. So a shopper with an address of their own is never counted with somebody else.
- **By the account's own email**, whose code or whose Google sign-in the shopper confirmed (ADRs 0130 and 0134). The email that a bag or an order has can be anybody's, and changes nothing.
- **What is counted together**: the unpaid holds of a day, the payments of a day that went back for a changed bag, the cash orders on their way, and, for the operator alone, the cash parcels that came back. A cash order counts for its mobile number as before. The ten pieces are one order's, whoever places it. What a closed account of the mailbox still holds counts too, until it is over (ADR 0215).
- **What stays by account**: the three unpaid holds an hour and the one hold at a time (ADR 0137). While an account's own payment runs, its checkout says nothing of a limit, since a press then answers that payment. Another account of the mailbox reads the limit.
- **An account in the group "No payment limits" is let through by itself.** Its mailbox isn't: the other accounts meet the limits, with that account's holds and orders counted among theirs.
- **Under one lock**, the mailbox's own (`hold-allowance:<sha256>`). So of two presses at the same moment one is counted before the other, whichever accounts they come from. The hash keeps the address out of Redis and of Medusa's log (ADR 0167).
- **No shopper reads of another account.** The refusals and the checkout's words are those of ADR 0195, and name none. The address that an account signs in with, and that its emails go to, stays as it is.
- **The operator is told once a day for a mailbox and a limit.** `limit_reached` names the account that pressed, and its sentence names every account that counts with it, so that the operator finds all the orders behind it.

How it is built: `mailboxOf` in `lib/mailbox.ts` is the one place with the rule. The mailbox is worked out each time and stored nowhere. `accountsOfMailbox` asks the database for the accounts whose email fits a pattern, and `mailboxOf` then says which of them count. The counts in `lib/pay-limits.ts` take those accounts where they took one.

Considered:

- A column with each account's mailbox. Rejected: a second copy of what the email says, which every way to make an account would have to write.
- Counting the three holds an hour and the one hold at a time by mailbox too. Rejected: two people who share a mailbox couldn't pay side by side, and the limits of a day stand over both.

Each press of Pay or Place order, and each load of the checkout, makes one read more, for the accounts. It goes through every account's email, which took about 20 ms for 50,000 of them.

## Every hold ends

A payment attempt holds its pieces for ten minutes (ADR 0137), and a payment that was made has 72 hours to become its order (ADR 0190). On 25 December 2026 the owner agreed when both end for a payment whose order can't be made yet, such as while Razorpay refuses its capture.

- **The 72 hours count from the attempt's first deadline, whatever its status.** Settle moves the deadline while it makes an order, so the first one is worked out from when the attempt was made. That goes for an attempt that is `settling` as for one that is `late`.
- **A try holds the pieces for as long as it may take**: two minutes, or ten fresh ones for a late payment, whose pieces are taken again. When it makes the order, the deadline stays there.
- **After a try that made no order the deadline is two minutes past the first one at the most.** From then on the pieces are on sale between the tries. The next try takes them again when they are free, and sends the payment back when another shopper has them. It goes for every try: the shopper's confirm, a press of Pay or Place order, Razorpay's event, and a visit of the job's.
- **The job goes on trying until the 72 hours are over** (ADR 0138): at each run in an attempt's first half hour, and once an hour after it. The owner agreed on 26 December 2026 that its visits hold the pieces no longer than another try does. So while a payment's order can't be made, another shopper can buy its pieces between two visits. The payment becomes its order when nobody else has them by the visit that can make it.
- **The last look ends it** (ADR 0190): within an hour after the 72 hours the money goes back, and the pieces are on sale. It is a visit of its own, also when the 72 hours end during another one. Inside them a payment still makes its order as soon as one can be made.
- **Razorpay's list of an order's payments decides what was paid** (ADR 0010). A payment that a browser names is the one taken when Razorpay signed it. Details that Razorpay didn't sign count for nothing, and the payment keeps nothing of what a browser sent. The store's own confirm still refuses such details with 400, and changes nothing.

How it is built: `settleWindowEnd` has the 72 hours and `deadlineAfterTry` the deadline, both in `modules/checkout/attempt.ts`. Settle writes the deadline with the failure, in its one write. A try that breaks off halfway, as when the backend dies, writes nothing, so its pieces stay held for the time that it took them for.

`attempt-ends.spec.ts` has this on the booted backend, with the clock moved: a confirm every minute, the last minutes of the 72 hours, the other shopper who gets the piece, and an order that is made in the last hour. It has the job's visits alone too: another shopper buys the piece between two of them and the money goes back, or holds it without paying and the job makes the order after that.

On the real Razorpay in test mode, 25 December 2026, two payments were made in its own window. The first had unsigned details beside it on the bag's payment session: the confirm made its one order, with one payment captured and nothing given back, and a second confirm answered the same order. The second was on an attempt whose 72 hours were set to be over in the database: a confirm changed nothing, and the job's next run gave the whole payment back.

Two more on 26 December 2026 were for the store's own job, each on a piece of which there was one, with the database set to refuse the order. After a visit past the first deadline the shop had the piece in stock again. Another shopper pressed Pay for the first piece, and the job's next visit gave that payment back whole. Nobody took the second, and once the database allowed it the next visit made the order, with one payment captured.

Considered:

- A column with the first deadline. Rejected: the moment an attempt was made says the same, also of the rows there are.
- The first deadline as the end of every hold, with no two minutes after it. Rejected: a try that fails for a moment, just before the deadline, would leave the pieces to somebody else before the job's next visit.
