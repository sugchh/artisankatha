---
status: accepted
---

# The store answers only the writes it opened, and one account holds, orders and gets back only so much

On 23 December 2026 an agent went through every door of the payments and of cash on delivery, as a stranger and as a shopper with an account. No money could be taken and no order placed for somebody else. Two things were left. Medusa answers routes that the store has no use for, and some of them ask nobody whose order or payment it is; only the edge keeps them from the internet. And an account could hold, order in cash and get back as much as it liked, and nobody was told.

The owner asked for all of it to be closed, and chose the three limits and their numbers the same day.

## The writes under `/store`

- **A list says which are open** (`lib/store-writes.ts`): what the storefront calls, and six of Medusa's own, its way to pay and a bag's promotions, that the store's cases go through. Every other write answers what a path that doesn't exist answers, whether Medusa has the route or not. So a route that an upgrade brings is shut until somebody opens it, and so is a new one of the store's own.
- An id in a path is an id, never a word. A new route that stands where a cart's id stands isn't let through by the cart's.
- Shut by this: returns, an order's transfer to another account, a search by `POST`, the price of a way to deliver, and a cart's taxes. The store's pages call none of them. The edge answers 404 to the whole of `/store` as well (ADR 0146), so no shopper sees a change.
- **The payment sessions under a payment collection keep to the customer of its cart** (`refuseOthersCollections`), as the cart itself does since ADR 0098, which had left them as Medusa has them. A stranger gets 404. A collection with no cart, such as the rest of an edited order, answers nobody in the shop: the operator takes that.
- **An open write of a bag takes whole pieces alone, one or more, and no metadata**, on the cart or on any of its pieces: each piece of a new cart's body is read as a line's own is. Medusa itself refuses neither, and an order's metadata is the store's own (ADR 0137).
- Reads stay as they were, each under its own rule.

## Two writes of Admin's own

An operator's session could go round the store's rules by two of Medusa's routes. Each refuses in words (`lib/shut-routes.ts`).

- **No workflow is run by hand, and no step of one ended** (`/admin/workflows-executions`). Any could be, by its name, such as the one that gives store credit, which ADR 0191 refuses. Reading what ran stays.
- **No draft order is made, and none becomes an order.** One that did had no payment and could have no address, so it never shipped, and its pieces stayed reserved. Medusa's page for drafts stays in Admin, and shows the words. A draft from before can be deleted, and nothing in it changed (ADR 0208).

## The three limits

The numbers stand once, as `pay_limits` in the business record, beside cash on delivery's limit. A change of one changes the rule, the pages and the sentences.

| What                                                                                                | At most | Then                                                                   |
| --------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------- |
| Pieces in one order paid online                                                                     | 10      | take some out and order them next, or pay in cash                      |
| Payment holds of 24 hours that nobody paid for, for an account, beside the three an hour (ADR 0137) | 6       | paying online waits until the first of them is a day old; cash goes on |
| Payments of 24 hours that went back because the bag had changed, for an account                     | 3       | the same                                                               |
| Cash orders on their way, for an account and for the mobile number they go to                       | 3       | pay online, or wait until one arrives                                  |

Why each is there:

- **A hold takes pieces off sale**, and the store's pieces are mostly one of a kind. Three holds an hour, each of a whole bag, left too much of the shop to one account. An hour a day of ten pieces is enough for a shopper whose payment keeps failing.
- **A cash order takes its pieces off sale until the courier brings its money**, and a parcel that nobody takes costs the store the courier both ways.
- **A payment that goes back costs the store its fee**, and the shopper nothing (below).

How they are counted:

- From the rows, never from a counter: the account's payment attempts of the last 24 hours, and its orders. So a restart, an emptied Redis or another browser changes nothing. The arithmetic is `modules/checkout/pay-limits.ts`, and the reads are `lib/pay-limits.ts`.
- By the mailbox of the account's own email, which signing in proves (ADR 0210). Below, "the account" is every account of that mailbox, except for the three holds an hour and the one hold at a time, which stay by account. A cash order counts for its mobile number too, in one form however it was written, since the courier and the operator go by it. ADR 0137 left the number out of the hold allowance, because anybody can type somebody else's. That still holds for paying online, which no number closes. For cash the owner chose to count it: the operator confirms each cash order on that number, so orders that somebody else placed to it are found and cancelled, and stop counting.
- Under the lock that the hold allowance takes, the mailbox's, and for cash one of the number beside it, taken in one go (ADR 0167). So of two presses at the same moment one is counted before the other, and both can't be the third.
- The number that was counted is the number the order gets. The start and the order are two steps, and the bag's address can be written between them. So the content hash of a cash order holds its mobile number (ADR 0137), and one that changed meanwhile makes no order. A payment online holds none, so correcting a typo in the number never sends one back.
- At a new press alone, before anything is held, charged or asked of Razorpay. A payment that is made, or whose window is open, is settled as always, and a second press on the same bag answers the hold it has.
- A payment that went back counts only when the bag wasn't what was paid for any more. One that the store caused never does: a piece that was gone or taken off the shop, a price that rose after the hold, or an order that couldn't be made. Nor does one whose bag was then ordered in cash (ADR 0205). Nor does one whose bag is as it was in all but its total, when the hold was over: the press after it, or the bag's page as it opened, brought the bag to today's prices (ADR 0194), and the shopper then paid in the first window. While the hold runs, another total is the shopper's own doing, such as a code taken off, and counts. An unpaid hold counts whether it ran out or a changed bag replaced it, as the hour's do.
- A hold that ran out unpaid stays one of the six when its payment comes later and goes back, whatever for: another bag was paying for the piece by then, somebody had bought it, or no order could be made. It was unpaid when its ten minutes were over, and the shopper's count doesn't go up. A late payment that becomes an order frees its hold, and one that came in time and went back for the store's own fault never counted. The attempt keeps which it was (`end_reason` stays `lapsed`), by what the store had seen when the hold ran out: Razorpay says when a payment was begun, not when the bank gave the money.
- The three holds an hour of ADR 0137 are asked for a payment online alone. They refused a cash order too, so a shopper whose payments had failed three times met "That's a lot of tries" on the way to pay that the page sent them to. Cash has its own three. One hold at a time stays for both, in words of its own (ADR 0204).
- A press that the hour's three refuse says from when it goes through again, in the owner's words of 24 December 2026: "We can hold pieces for you 3 times an hour while you pay. You can pay online again from 8:05 pm, or choose cash on delivery now." It names cash only where the checkout offers it for this bag, at this PIN code and to this account, and otherwise ends after the time. The checkout says the pause before the press too (ADR 0204). When a limit of the day stands too, the one that ends last is said, before the press as well. The refusal carries why (`details.reason`), and `GET /store/customers/me/online-payment` from when. Until now the shopper read "That's a lot of tries. Wait up to 10 minutes, then try again.", and a press after 10 minutes was refused again.
- A cash order is on its way until it is delivered, came back to the warehouse or is cancelled.

**What a shopper reads** comes before the press where the page can know it. The bag says over its lines that an online order has up to 10 pieces, and how many to take out. The checkout turns the card of paying online off and says why, and from when it opens again (`GET /store/customers/me/online-payment`). Cash on delivery's card does the same through the delivery check, where its other reasons are. With neither open there is nothing to press: why each is closed, and when paying online opens again, stand in place of the ways to pay (ADR 0204), and no sentence sends the shopper to pay online meanwhile. Until the PIN code says whether cash is offered, the button is off. The mobile number is known only at the press. No sentence says that the shopper did anything wrong, since most who meet one did nothing wrong.

**The operator is told** (`limit_reached`) with the press that fills a limit of the last three, once a day for each account and each limit. It is told at the filling and not at the first refusal, which may never come. Pieces aren't told: that is a large order, and the page says what to do. Each account and limit is an issue of its own in Sentry. Every other label is one issue, since what it names comes again until it is put right, and this comes once.

**The operator reads how many cash parcels came back**, too, since one that is back is no longer on its way. The report of `cash_orders` says how many came back in the last 90 days, the account's or its number's, whichever is more. An account at no limit is told of with its next cash order once 3 came back, as `parcels_back`, at most once a week. Neither stops a shopper or shows them anything: the operator's confirming call decides.

**An honest shopper is let through** by putting them into the customer group "No payment limits" in Admin (`deploy/README.md`). The three of the account then stop counting for them, and for no other account of their mailbox (ADR 0210). The ten pieces and the three holds an hour stay. The shop has no route that writes a group.

## The speed of a payment that goes back

A payment that can't become its order goes back at Razorpay's `optimum` speed (ADR 0138): at once where the shopper's bank can, and in 5 to 7 working days where it can't. Razorpay keeps the fee of the payment either way, and asks a second one for an instant refund, together about 2.4% of the bag at its prices of December 2026.

The normal speed would save the second fee and cost the shopper up to a week without the money. They pressed Pay, paid, and have no order. They may want to pay for the same pieces again now, and may not have the sum twice. So the speed stays, for a payment that made no order alone: an order's refunds go at normal speed (ADR 0199). What it can cost the store has an end: eight payments for a day's holds of one account ("How many can go back" below).

## How many can go back in a day

Three, for a shopper who pays, changes the bag and pays again: the fourth press is refused. Of the holds that one account takes in 24 hours, eight at the most can end in a payment that goes back.

The count is taken at a press, and a payment is never refused once it is made. Razorpay's order can be paid after our ten minutes, for as long as three days, and it can't be closed. So each of the six unpaid holds can still be paid later. Two more fit beside them, whose payments came in time and went back since the bag had changed: the third of those closes paying online. A payment whose bag was ordered in cash instead can come beside the eight (ADR 0205): up to three for each cash order, of which three can be on their way.

A lower number would need one of two things. The store could refuse a payment whose money it holds, which it never does. Or it could count the payments that came in time among the six too, which makes six of the eight: a shopper whose bank said no five times, and who once changed the bag after paying, would then be refused a press earlier. The owner's six are for that shopper, so it stays at eight.

## What a case showed

- `doors.spec.ts` reads Medusa's own route files, asks each write as a stranger and as an account, and holds the open ones to its list. A payment under way survives what others send. Both failed first. An open path with a word where an id stands answers as nothing, and a collection with no cart answers nobody.
- `pay-limits.spec.ts` has each limit on the booted backend: the press past it, the way to pay that stays open, the day that passes, the parcel that arrives, one account that presses four times at once, two that press for one number at once, two bags that take turns at one piece, a payment that comes late and makes no order beside one that came in time, and what the operator hears. A payment that is under way makes its order at a full limit. Each of these goes red on a copy with its rule taken out.

## Considered options

- A list of Medusa's routes to shut. Rejected: the next upgrade's isn't on it.
- Shutting those six too. Rejected for now, as in ADR 0135: cases from `main` go through them, to hold them to the store's rules.
- Counters in Redis, as the limits on tries have. Rejected: they forget when Redis is emptied, and the rows say it already.
- A security check before each hold. Rejected: every honest shopper would meet it, and it stops no person.
- Counting the shopper's address. Rejected: many shoppers share one through their carrier.
- Telling the operator of each refusal. Rejected: one account could fill the inbox.

## Consequences

- An order of more than ten pieces paid online becomes two. Each has its own delivery: of a bag of eleven that went free, the eleventh piece alone costs ₹99 to deliver when it is under ₹1,500.
- Three people who have their cash orders sent to one number, such as an office's or a mother's, close cash to a fourth.
- A cash order to a number that isn't the shopper's counts for that number until the operator cancels it, which the confirming call finds. Paying online stays open to the number's owner.
- Each mailbox has a count of its own (ADR 0210). Two shoppers whose bags hold one piece in turn have twelve holds a day between them, and the operator is told of both.
- A payment whose bank answers after its ten minutes, when the shopper had pressed Pay again, goes back as one of a changed bag, and counts. Three in a day would close paying online.
- A cash order whose parcel the courier lost stays on its way until somebody ends it. The guide says how.
- This replaces ADR 0098's line that the payment sessions under a payment collection stay as Medusa has them, and, for cash orders alone, ADR 0137's that no typed number is counted and that the three holds an hour refuse them.
- Each new press of Pay or Place order makes three more reads, one for cash one or two more, and a load of the checkout one more request.
