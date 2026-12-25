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
- **What is counted together**: the unpaid holds of a day, the payments of a day that went back for a changed bag, the cash orders on their way, and, for the operator alone, the cash parcels that came back. A cash order counts for its mobile number as before. The ten pieces are one order's, whoever places it.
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
