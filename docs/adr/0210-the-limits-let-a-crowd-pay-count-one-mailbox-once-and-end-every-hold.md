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
- **What one shopper may do is counted by their bag, their attempt and their account**, and stays as it was: ten presses for a bag and 20 confirms for an attempt in ten minutes (ADRs 0091 and 0100), and what one account may hold, order in cash and get back (ADRs 0137 and 0195).
- The other limits of an address stay too: the delivery check, Sign in, Register and Connect Google. So do the ten minutes, and the words of a refusal.

`crowd.spec.ts` has 20 shoppers behind one address on the booted backend: each presses Pay five times, asks five times for the payment to be confirmed, and asks all that the payment-confirming page does in its minute. Every request is answered, and each shopper's five presses share the one attempt that holds their piece.

Considered: more presses of Pay alone. Rejected, since the same crowd meets the other two next.
