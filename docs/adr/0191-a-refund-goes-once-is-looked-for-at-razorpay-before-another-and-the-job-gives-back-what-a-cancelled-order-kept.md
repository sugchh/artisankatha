---
status: accepted
---

# A refund goes once, is looked for at Razorpay before another, and the job gives back what a cancelled order kept

On 23 December 2026 the owner asked for every payment bug to be fixed. Seven were about an order's refunds. Each was seen on the booted backend, and the first three on the real Razorpay in test mode.

- Admin's Refund waits 10 seconds for Razorpay. When the answer was lost, Admin said that it had failed. The next press sent the money again: ₹500 went twice, and the books had one.
- A cancelled order whose refund Razorpay refused, or didn't answer, kept the shopper's money. Medusa catches that failure and cancels all the same. Nobody was told, and the email said "There's nothing to pay". Admin's Refund on that order sent the money, answered an error, and sent it again at the next press.
- A refund that Razorpay takes and fails later was never read again.
- A backend that died in the call left a refund that waited for ever. Its shopper's page and a later cancelled email said that it had gone.
- Refund and Cancel order in the same second gave everything back on an order that still stood. Two refunds in the same second wrote four transactions.
- After a database fault, the next refund wrote the first one down with its own amount.
- A Cancel order that stopped halfway answered "already has an existing active order change" at every later press.

Admin also offered a refund a second time, once the piece that it was for came back.

The same day a review and two attackers tried the first cure, on the stand-in and on the real Razorpay. What they found is in here too, and in "Found by the second look" below.

## What always holds

- **One run at a time works on an order's refunds.** Admin's Refund, Cancel order and the follow-up job take the order's lock (`order-refunds:<order id>`). A Refund that finds another under way isn't sent, and says so. Two presses in the same second send one refund: one that began before another had its answer knows nothing of that answer, so it isn't sent, however late in the other it came. Two that the operator makes one after the other both go. Cancel order waits up to 30 seconds, and then gives back what is left.
- **No money goes while Razorpay holds a refund of the payment that the store has no word of.** The provider itself refuses it, whoever asks (`service.ts`, `refundPayment`). The press looks at Razorpay's list first and writes down what it finds, such as a refund made in Razorpay's dashboard. Create shipment asks by the same rule before it books an order paid online (ADR 0192). When that is the amount asked for, it is the answer. For another amount nothing is sent, and the operator reads why.
- **No press sends money while Razorpay holds a refund of the payment that no press was answered about.** That is what a press can know for certain. The refund it asks for may be there already: from a press whose answer got lost on the way to the operator, from the job, from Create shipment or from the dashboard. So the press reads Razorpay's list, writes down what is new in it, and stops with words while any of it is untold, whatever its amount. The press after that sends, and is asked first when it is for that same amount (ADR 0198). What this press itself found, one refund or all of them together, is its answer when the amount is the one asked for.
- **The telling is what is written down, and only once the answer has gone out.** The payment's data has a record of each refund by Razorpay's own id, and `told_at` on it says when a press was answered about it (`pressRefund`). A run that stops anywhere before that leaves the refund untold: a lost connection to the database, a dead backend, a browser that was closed. The mark can only be missing where it isn't needed, which costs one more answer and no money.
- **After no answer, or a refusal, Razorpay is asked for its list again** before anything is said (`refundOnce`). A refund that is there is taken for the answer. Two refusals don't say that nothing went. "Duplicate receipt found" says that Razorpay has one under the receipt, or is making it. "invalid request sent" comes when two refunds of a payment meet in the same moment, and one of them is made. After either, with nothing in the list, nobody knows yet, as after no answer. And a refusal of a second press, such as for a low balance, says nothing of the first: a refund that waited goes on waiting.
- **A refund keeps one receipt until it has gone.** Razorpay takes a receipt once, whatever the amount (seen in test mode), so a request that lands late can't become a second refund. That holds after the job has given a refund up as well: the next press for the same amount asks under the receipt of the last one that didn't go, and so does the job for a cancelled order. So wherever the store says to press Refund again, the press can't send twice what no list had shown. A receipt is free again after a refusal (seen). Nobody could learn whether it is after a refund that Razorpay took and then failed, since test mode fails none. So the next one goes under the receipt with the number of the try, `<receipt>_2`, once Razorpay itself says that the first failed. This holds for the refunds of ADR 0138 too.

## What a row says

- `succeeded`: the money went. Only these count as given back, on the shopper's page and in the emails too.
- `pending`: it was asked for, and nobody knows whether it went. Medusa leaves one when the backend dies in the call, and writes `failed` after any other failure of it: an answer that doesn't come, a list that can't be read, a database that goes away. The store puts each of those back to `pending`.
- `failed`, which Medusa hides: Razorpay said no, and nothing went. Nobody looks at one again, so only Razorpay's own no may write it.

A refund that Razorpay took and failed keeps `succeeded`, since the order's books, its credit note and its email have it. That it failed is in the payment's data, beside Razorpay's id of it. The one that is sent again has an id of its own, so it is untold until a press reads of it. None of this is on the row: the row's last change says when a refund went, and a cancelled order's shopper would have got a second email.

In production no older row is `pending`: its database was made on Medusa 2.23.1, which has written the status since its first refund. A development database can hold refunds from before 12 December 2026, which the update marked `pending`. The job marks one as gone when Razorpay has it.

## What the job does

The follow-up job looks at the refunds of the last 30 days, from 10 minutes after each: once an hour for 3 days, then once a day. A bank can fail a refund days after Razorpay took it, so the job's usual 3 days are too few. Once Razorpay has processed a refund, nobody asks about it again. The time of the last look is in Redis, under the order's id. A Redis that was emptied costs one look too early, and no refund.

- **A refund with no answer** is written down when Razorpay has it, and the next press for the same amount first reads that it went. When Razorpay doesn't have it, the job sends nothing: the operator may have wanted another amount by then. It takes the row away and tells (`refund_failed`, with the order), and since ADR 0200 it goes on telling once a day until the refund is dealt with. What it says depends on what went back from Razorpay's dashboard since the press, for an operator who hears nothing may make the refund there. One of the same amount is taken for it, and there is nothing to press. One of another amount may have been for it too, and only the operator knows. With none, Refund is theirs to press again. A refund that waits and is more than Razorpay still has of the payment can't land any more, so any look takes it away at once: Medusa would count it, and refuse to write down what went in its place.
- **What a cancelled order kept is given back**, all of it, under the receipt that Cancel order asked for it with, until it goes. Each try that fails is reported. Order operations says meanwhile how much is still to go, and after the 30 days that the store has stopped (ADR 0200). The shopper gets the refund email then, since the cancelled email said that the refund hadn't started. It also gives back a payment that Razorpay's event added after the cancellation, which ADR 0168 left to the operator.
- **A refund that Razorpay failed** is reported. The job sent it again as well, until ADR 0199: since then it waits for the operator's press, on a cancelled order too. The order's books, its credit note and its email stay as they are: it is the same refund. A press for its amount sends it too, and says in words that it did and sent no other: Admin shows nothing new, and the operator may have meant another. One that the operator has made in Razorpay's dashboard since, of the same amount, is taken in its place. So is one that wouldn't fit beside it, since Razorpay took no more than the payment, and what is short of the failed one after that is sent. A failed refund of which the dashboard gave a part is at its end only once the rest has gone too. When the whole payment has gone back there, nothing that failed is still to go: the dashboard's refund is for what failed first, and the rest of it is written down as new. A larger amount from the dashboard may have been for the failed one too, and only the operator knows, so the report says so.
- **Books that a fault left open** are finished: a refund's missing transaction with its own amount, and what it takes off the order's total. Medusa's next refund would have written it down with the amount of that next one, for a refund that never went as well. So a press finishes them too, before it sends anything. The store writes what a refund takes off the total first and its transaction last, so a run that stops between them is finished by the next. It counts from the total and the transactions themselves, and puts the order's summary right: Medusa keeps one for each version, and one that it undid halfway counted the refund twice.
- **A cash refund whose backend died** is written down, since the operator sent the money by UPI before they pressed. The same UTR pressed again is the same refund.
- **What a run wrote that was given up and went on after the next** (ADR 0167) is taken back: a refund's transaction that is there twice, what it took off the total twice, and the pieces of a cancelled order that Medusa reserved again. An order that was credited more than it should be offers its operator more to give back. A cancelled one can be so without any of this, when an edit had taken a piece off before, and comes to nothing too.
- **A Cancel order that stopped once the money had gone** is finished, since the operator pressed it: its backend died, or the database went away. When the order's own row was written and only the answer was lost, Medusa undoes the rest, and the pieces of a cancelled order would stay reserved for good. The press reads the order again and puts that right, or the job does. Redis holds a note of each while it runs. The job reads that note again once it has the order's locks: the press may have ended meanwhile, or been refused, and then there is nothing to finish. One that fails is `cancel_unfinished`. While the note is there the order still stands, with its pieces free and its money gone. So Create shipment refuses it, and the job neither reports it as an order with a piece that isn't reserved (ADR 0193) nor does anything else for it.

The refunds go beside the job's other work, so an Amazon or a Razorpay that doesn't answer holds back only its own.

### Why the job gives a cancelled order's money back by itself

ADR 0138 has the operator run a refund again that Razorpay refused, and ADR 0168 has the job repair no payment. Both fear a refund made twice. For a cancelled order that can't happen here. The amount is everything that is left, and Razorpay refuses more than it took. The receipt is the same at each try. And the store looks at Razorpay's list first, so a refund that the operator made in the dashboard is found. What stands on the other side is a shopper's whole payment, kept for as long as nobody notices.

One way to pay twice stays: the operator sends the money by UPI while the store goes on trying. The guide says not to.

A refund in part is another matter. Only the operator knows whether it is still meant, so the job never sends one that didn't reach Razorpay.

## Admin's two routes

`POST /admin/payments/:id/refund` and `POST /admin/orders/:id/cancel` are the store's own files, which take the place of Medusa's (its loader lets a project's route replace one of the same address). Medusa's checks of the body and of the operator still run before them, and Medusa's own workflow still does the cancellation. Its payment module sends the ordinary refund, and the store's own workflow (`record-refund`) writes it on the order. Medusa's writes the transaction before what the refund takes off the total, and a backend that died between the two left an order that asked the shopper for the store's own refund, with nothing to tell so. Look at both when Medusa is upgraded.

- What a refusal says is what Admin shows, so it is written for the operator, and answers 400. Sentry isn't told of it: the operator is there.
- Neither runs while the order has an edit, a return or a claim open, but for a receive with no piece in it, which each closes first (ADR 0197). Medusa sends the money first, and then can't write it down. One that opened in another tab just after that look had the same end. So Medusa's routes that open one wait under the lock of the order's refunds (`lib/wait-for-refunds.ts`), 20 seconds at most. So does the confirm of an edit (ADR 0194): Medusa closes the change first and reserves the pieces after it, and an order that was cancelled in between kept them reserved. One whose browser went away meanwhile opens nothing, and confirms nothing. The lock is held until Medusa has answered, and a minute at most: it is renewed for as long as it is held, so nothing under it may wait for a browser alone. Every other lock of the store ends with its own work.
- A refund by UPI is written once for each transfer: the same UTR and amount on the same payment is refused. So is another amount under it, at first. Typed ₹149 for a transfer of ₹1,499 and then put right with ₹1,499, it was written down as ₹1,648, with emails and credit notes to match, and Admin takes no refund back (24 December 2026). The refusal names what is missing of the transfer, and that alone goes, with a refund reason and within the hour. Pressed without the reason, it gets the same words again. The same UTR on another order goes, since one transfer can pay for two.
- A refund of a cancelled order goes when it is for everything that is left, and at once. Another amount is refused, since the rest is owed too.
- A refund of a payment that another attempt took is refused: its own attempt gives it back (ADR 0168).
- Store credit is refused (`POST /admin/orders/:id/credit-lines`). The store has none, and Admin's refund form offers it only beside Medusa's loyalty plugin, so today it takes a program that uses the API. Medusa's route adds what is owed back to the order's total, so no money goes, and the next invoice charges it on the pieces that are left.

## What was marked as paid

An order paid online can hold a second payment, for a piece that an edit added: the shopper paid by UPI, and the operator pressed Mark as paid (ADR 0192). Medusa's own provider keeps that one, and a refund by it writes a row and sends nobody anything. The shopper read that it was on its way to the account they had paid from.

- Refund on such a payment is the operator's transfer by UPI, as on a cash order's: the press names its UTR as the note, or is refused. The email then says that it was sent by UPI, with the UTR, in the words a cash refund has.
- Cancel order has Medusa write a refund of it too. The operator is told, as `refund_failed`, since only what Razorpay took goes back by itself. They are told once, by whichever run ends the cancellation, from the order as it stands then: the one that had Medusa's refund written may have stopped before it could tell. A press of Refund on the cancelled order says how much of it is still the operator's to send.
- The cancelled email and the order's page tell the two apart, in the owner's words of 23 December 2026: "We've started a refund of ₹1,598 back to the account you paid from. We'll send the other ₹1,499 to you by UPI." While Razorpay's part hasn't started, its own sentence stands before the second. A part that the operator had sent back before the cancellation isn't named again: it had an email with its UTR. The refund that Medusa writes for the rest isn't shown as one, since it sent nobody anything. The view has `refund_by_upi_paise` for it.
- A cash order that had been marked as paid before its parcel, which no order can be since ADR 0192, said "We've sent everything you paid … back to you by UPI" once it was cancelled, and nobody had. It says "You paid ₹1,150, and all of it goes back to you by UPI."
- An order made in Admin has no payment of the store's own, and is left as it was.

## A refund before the piece is back

Medusa takes a refund off the order's total when nothing was owed yet. When the piece comes back, it takes its price off as well, and Admin offers the same money again. Pressed, the shopper got ₹2,998 for a piece of ₹1,499, with two credit notes.

Medusa also takes a piece's price off as soon as a return asks for it. So Admin offers the money before anything is here: with two pieces asked back and one received, its button said ₹2,998 and sent that. A shopper who never sends the piece has both.

The store takes both off what Admin says is owed: what was refunded before it was owed, and the price, as it was paid, of the pieces that are asked back and aren't here (`offerOf`, `lib/refund-work.ts`). A refund of more than that is refused, and the operator reads what is really left. It goes through when they choose a refund reason and press again within the hour, such as for a broken piece whose price goes back before it does. The ordinary order of things, the piece first and then its refund, never meets this, and neither does a refund for goodwill on an order with no return. Since ADR 0198 this is one of the rules behind one question, which also asks once nothing more is owed for the pieces that came back.

The refund of the last of what is left says that the early one was for the same pieces after all. The store then takes it back from what it had taken off the total, so the order adds up: Admin offers nothing more, and Create shipment takes an order that was edited down after a part had gone back. Before, Refund named ₹1,299 and Create shipment then refused the order for ₹200 too much. When the early refund was for all of it, nothing is left to press for, and what Admin offers stays wrong. The guide says to receive or edit first.

## What the shopper reads

- The cancelled email and the order's page say that the refund hasn't started, how much it is and where it goes, for as long as Razorpay hasn't taken it. The view has a field for it, `refund_owed_paise`, from the payments that paid for the order. Of an order of which some had gone back before it was cancelled, both name that part apart from the rest (ADR 0205).
- A cash order's money goes back by UPI, and both say so.

## When Razorpay is busy

Razorpay turns some calls away just after each full fifth minute, in test mode at least: 429, "Too many requests". On 23 December 2026 one read a second met 6 of them in the 30 seconds from such a minute, and none in the 30 before it or two minutes later. The follow-up job ran at that very second. Each one cost a shopper's refund an hour, and a refund that wasn't heard its record (above).

- The jobs start at other seconds: the follow-up job at 20 seconds past the third minute of each five, the reconciler at 40 seconds past each second minute.
- Razorpay says how long to wait, 2 or 3 seconds (`Retry-After`). The client waits that long, 5 seconds at most, and asks once more. It does so for a capture and a refund too, which it never repeats after any other failure: a call that was turned away did nothing.
- A refund that was turned away twice is known not to have gone, and the operator reads so.

## Found by the second look

| What happened                                                                                                                                                    | What it cost                                                                             | Since                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------- |
| A refund that Razorpay failed was sent again, and pressed once more: its answer lost, two presses at once, nothing new to see in Admin, or made in the dashboard | the refund's amount, twice                                                               | none goes while one is untold                 |
| Razorpay's list wasn't answered as a refund was being written down                                                                                               | the order, its credit note and its email never had it                                    | only Razorpay's no hides a row                |
| A failed refund was made again in the dashboard                                                                                                                  | every later refund of the payment was refused, and the rest of a cancelled order stayed  | the provider knows it by the payment's data   |
| The same UTR was pressed twice                                                                                                                                   | two refunds, two emails and two credit notes for one transfer                            | one for each transfer                         |
| The last write of Cancel order went unheard                                                                                                                      | the pieces stayed reserved for good                                                      | the press reads the order again               |
| Edit order opened in another tab during Cancel order                                                                                                             | the money went back, and the order stood                                                 | the opening waits                             |
| The database failed once as a lost refund was being written down, and the operator pressed again                                                                 | the refund's amount, twice: the first cure marked a refund last                          | the telling is marked, and after the answer   |
| The tab of a waiting edit was closed                                                                                                                             | the lock was renewed for good: no refund, no cancellation, and the job said "under way"  | it ends with Medusa's work, or after a minute |
| Postgres ended a connection in the middle of a press                                                                                                             | the same, and the press never answered                                                   | every run ends after 5 minutes (ADR 0167)     |
| The backend died between a refund's transaction and what it takes off the total                                                                                  | the order asked for the refund's amount again, and the guide has the operator collect it | the total first, the transaction last         |

## Found by the third look

An attacker who had never seen the code, on 24 December 2026, with the store's own refund code on a Medusa and a Razorpay in memory: 8,000 orders, each with an operator who does what Admin and Sentry say, beside lost answers, a bank that fails refunds, a dead backend and the dashboard.

| What happened                                                                               | What it cost                                                                           | Since                                   |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------- |
| An unanswered refund was made in the dashboard instead, and Sentry then said to press again | the refund's amount, twice                                                             | the dashboard's answers for it          |
| The same, with no room for both in the payment                                              | every later look failed: no books, no credit note, and a cancelled order kept the rest | one that can't land any more gives way  |
| "Duplicate receipt found" was told as "Nothing was sent"                                    | the refund's amount, twice, at the next press                                          | nobody knows yet                        |
| The bank failed a refund, and a part of it went back from the dashboard                     | the rest was tried once more and then forgotten                                        | it is looked at until the rest has gone |
| Cancel order stopped after Medusa's refund of what was marked as paid                       | nobody was told to send it                                                             | told from the order as it stands        |
| A run that was given up went on after the next                                              | the order asked for a refund's amount, or its pieces stayed reserved                   | the job looks once more                 |
| The job met a Cancel order that was going well                                              | a `cancel_unfinished` for nothing                                                      | it reads the note again under the lock  |

## Tests

- `integration-tests/http/refunds.spec.ts` presses Admin's own routes beside a Razorpay that refuses, that doesn't answer, whose answer is lost, and that fails a refund later, and beside a database and a backend that stop halfway. It holds Razorpay's refunds, the order's transactions, the credit notes and the emails against each other.
- The rules are pure functions, `lib/refund-work.ts` and `lib/refunds-owed.ts`, with their edges in unit cases. So is `refundOnce`.
- Both stand-ins for Razorpay now say of a refund what the real one said on 23 December 2026: a receipt once and an empty one as none, no more than it took, its own words, the newest first and 100 at most. And what it said on 24 December: of two refunds of a payment in the same moment one is made, and the other is "invalid request sent". The booted tests' one can also be busy, with the real one's 429. That a failed refund keeps its receipt is a guess, the harder way.
- Measured on the real one in test mode on 24 December 2026, with 24 refunds of ₹1. An answer takes some 2.3 seconds, and the list had the refund at the first read after it, 8 of 8. A request whose connection was cut within a second was never made. One cut after 1.4 seconds or more was made, and was in the list 0.8 seconds later. The same receipt while the first was on its way answered "Duplicate receipt found". So 10 minutes is long past the time in which a refund still turns up, and the receipt covers what the list might leave out all the same.
- Razorpay's documents say that a read answers 10 refunds unless it is asked for more. The real one gave 30 of 30, and 100 of 101. So the client asks for 100 only when 10 or more came.
- Old cases that changed, all of them the follow-up job's own (ADR 0168) and none of `main`'s. Three of `follow-ups.spec.ts`: "writes, sends and reports nothing for orders … in order" and "touches no payment online of an order that was cancelled …" take their snapshot after the job's first look, which now keeps that Razorpay has processed the refund; "records the payment online that paid for the order, and leaves the one before it …" has Admin's Refund on the earlier try's payment refused, where it used to go and was written on the wrong order. And "runs every five minutes …" of `follow-up-job.unit.spec.ts` has the new schedule.

## Considered options

- Cancel order refused while Razorpay refuses the refund. Rejected: the pieces would stay reserved, and the shopper would wait, for as long as the store's balance is low.
- A report alone, with the operator pressing Refund. Rejected: above. The press works all the same, for whoever doesn't want to wait an hour.
- A key for each press, sent by the browser, so that Medusa knows a press again. Rejected: the dashboard is Medusa's own, and a new press of its form is a new key.
- Two equal refunds within a minute taken for one. Rejected: an operator may mean both, and a shopper would be told of one.
- Razorpay's sum held against the order's before each send. Rejected: the two agree in the very cases that sent money twice. The refund is written on the order, and the operator hasn't read so; or one failed and was sent again, and the sum is what it was. What Razorpay holds is held against what the operator was told, by the refunds' ids.
- A mark on a refund that went without a press that heard so, which was the first cure. Rejected: something has to write it, and whatever stopped that run left a refund that read as if it had been told.
- A refund that is sent again kept as a `pending` row until it goes. Rejected: the row would say that nobody was given the money while the books have it, the shopper's page would drop it, and the press after a try that went would still read nothing.
- Razorpay's `refund.failed` and `refund.processed` webhooks. Rejected for now: they need a setting in Razorpay's dashboard, and one that is lost would need the job all the same.

## Consequences

- A press of Refund asks Razorpay for its list once more than before.
- The first press after a refund that no press was answered about is answered with words, also when the operator means another one. So is the first on a payment that was refunded before this release.
- An order whose refunds stay in another run's hands for 10 minutes is reported (`refund_failed`). Every run ends before that, so it is one that doesn't.
- One way stays to press twice for one refund: the answer went out, and the network lost it before the operator read it. Admin lists the refund then, so the guide says to reload the order first.
- An edit, a return, a claim, an exchange or a transfer that is opened while the job looks at the order's refunds waits for that look, a few seconds.
- A cancelled order from the 30 days before this release whose money never went back gets it at the job's first run. Production has none: ordering was paused. The development store may.
- A backend that dies in a press leaves the order's lock for up to a minute. Until then a press reads that another is under way. Tried on 23 December 2026 with a backend killed while Razorpay made a refund: the money went once, and the press after that minute wrote it down.
- While Razorpay is away, Cancel order takes up to about 40 seconds, and Refund up to 30.
- A refund that is still `pending` counts in Medusa's own sums, so Admin lists it beside the others with no word of its state.
