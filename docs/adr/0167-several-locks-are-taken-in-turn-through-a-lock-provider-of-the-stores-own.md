---
status: accepted
---

# Several locks are taken in turn, through a lock provider of the store's own

Since the locks live in Redis (ADR 0164), orders for the same two pieces can block each other. Medusa's Redis provider, asked for several locks, takes each as it comes free and keeps it while it waits for the others. Two orders then hold one piece each until both give up after 5 seconds. A buyer who has paid is told that the payment is still being confirmed, and a cash buyer gets an error. The piece a failed order had got stays locked for up to a minute, so nobody can buy it. The in-memory locks were taken in order, so this came with ADR 0164. No release has it.

Pay's own hold was fixed first: it took all its locks or none. That left Medusa's own steps, which take several locks when an order reserves its pieces, is cancelled or ships. On 22 December 2026 the owner chose a lock provider of the store's own.

## The provider

- `src/modules/locking` is a provider of Medusa's Locking module, over Medusa's Redis one. `medusa-config.ts` names it in a run, in place of `locking-redis`. The lease, its renewal while a job runs and its release stay Medusa's.
- It changes one thing. Several locks are taken one after the other, sorted, for every caller, Medusa's own steps included. Whoever holds one only ever waits for a later one, so two callers never wait for each other.
- A request waits once, not once for each lock, so a caller's `timeout` means what it says. A wait that runs out gives back every lock it had got, and says so in Medusa's own words, which `src/lib/locks.ts` reads.
- `acquire`, which Medusa's `acquireLockStep` calls again and again until its time is up, takes every lock or none. An owner that asks for more keeps the locks it had.
- With one lock it does what Medusa's provider does.
- It wraps Medusa's provider and doesn't extend it. It asks Medusa's for one lock at a time, each inside the job of the one before, through the calls every locking provider has. To extend it would mean replacing `acquire_`, a method inside Medusa's class. That is shorter, but once an upgrade renamed the method, the fault would be back without an error. One read still knows Medusa's insides: which locks an owner has already, from the loader's connection and the start of the keys' names.
- Pay's hold is one plain `execute` again (`underInventoryLocks`).

## Every run ends

Medusa's provider renews a lock for as long as its job goes on, and a job can go on for ever. Postgres ends a connection in the middle of a transaction, as when it is restarted, and what waits for its answer never hears. On 23 December 2026 a Refund and a Cancel order that met this never answered, and the order's refunds stayed locked until the backend was restarted (ADR 0170).

- The store's provider gives up a run after 5 minutes, whoever took the lock, and lets go of it. A job of the store has 15, since it takes the locks of one order after another. The longest runs that still go on need two, a Cancel order beside a Razorpay that never answers, and four, a Create shipment whose every call to Razorpay and Shiprocket is answered at its second try.
- Nothing stops the code of a run that was given up: it goes on where it was if its answer comes after all. So whatever sends money or a parcel asks first whether its run still has its locks (`assertHeld`, `lib/lease.ts`): each write to Razorpay and to Shiprocket, each write of an order's refunds, what a courier's step keeps on the shipment, and the start of its fulfilment. A lock that Redis gave to another ends a run in the same way.
- What such a run may still write is Medusa's own, in the workflow it was in: the one write that the database held back, and what that workflow does after it or undoes. The next run has done the same by then, and Medusa's tables take a second one. On 24 December 2026 an answer held back past the run's end left a refund's transaction on its order twice, or what it takes off the total, and the pieces of a cancelled order reserved again, for good.
- So a run that was given up while it had an order's refunds is noted in Redis, by whoever waited for it and by the run itself if it ends after all. The follow-up job looks at each such order in its next run, and takes back what is there twice (`mendBooks`, ADR 0170). Until then, some five minutes, the order's sums in Admin can be out by that refund. No money moves by it.
- A workflow's steps run inside the call that started it, on Medusa's Redis engine too, so they ask of the run they are a part of. A step that the engine took up from its queue would have no run to ask of, and `assertHeld` would let it pass. The store has none: no step of its own waits, or is tried again later.
- The locks that a workflow takes by Medusa's own steps, settle's and an edit's among them, aren't runs of this kind. Each has a time of its own in Redis, renewed by nobody.
- **The making of an order is a run of this kind** (24 December 2026). Settle makes it under a third lock, of the bag's making, which is renewed until the order is made or undone, and another settle waits for that lock before it looks for an order, as it waits for any. With settle's two locks alone, which go after two minutes, another settle could take over an order that was still being made. When the first was given up after five, Medusa undid the order, though its shopper had read that it was placed.
- A making that is given up counts as one whose backend died. Whatever its completion writes with refuses it (`askingFirst`, `lib/asking-first.ts`), so it neither goes on nor undoes anything. The next settle finishes the order, and its payment is recorded by Razorpay's event, or for a cash order by the operator (ADR 0172). A backend that does die still holds up its shopper for two minutes and no longer.
- **An attempt whose order isn't there any more is open again.** Medusa can also make an order without settle, on Razorpay's word, and nothing holds up what it undoes then. So the job that finishes late payments asks at each run whether the orders of the attempts that became one in the last 72 hours still have a row, a cancelled or a hidden one too. For one that has none settle makes the order again, under a new number, in cash as well, or gives the payment back when its piece has gone. The operator is told, as `order_gone`.

## Measured

In a cloud session on 22 December 2026, on Medusa 2.23.1: the booted backend, its real routes, Postgres and Redis, 30 rounds for each row, new pieces and bags in each. A round fails when any shopper in it fails. "Before" is Medusa's provider with Pay's hold all or none.

| At once                                              | Before: rounds failed | After: rounds failed |
| ---------------------------------------------------- | --------------------- | -------------------- |
| 3 or 6 press Pay for the same two pieces             | 0                     | 0                    |
| 4 press Pay while another's hold is being written    | 0                     | 0                    |
| 4 cash orders for the same two pieces                | 3                     | 0                    |
| 2 payments confirmed for the same two pieces         | 0                     | 0                    |
| 4 payments confirmed for the same two pieces         | 14                    | 0                    |
| 1 or 2 confirmed while as many press Pay             | 0                     | 0                    |
| 6 cash orders whose bags share one piece or two      | 7                     | 0                    |
| 6 payments confirmed whose bags share a piece or two | 24                    | 0                    |

- Each round that failed left a piece locked before, and none did after.
- On the locks alone, 100 rounds of 20 requests for the same two: all 100 failed before and none after.
- To place a cash order took 556 ms where it took 552 with one piece in the bag, and 609 ms where it took 610 with two (medians of 60 orders each, the two sides taking turns, with other work on the machine).

## Tests

- `order-taken-over.spec.ts` has the orders that two settles meet at, and those that aren't there any more. A write of the first settle gets no answer there, and its locks are taken out of Redis.
- `events-and-locks.spec.ts` has the provider's own cases, on the booted backend's Locking module, and `checkout.spec.ts` the orders': four cash orders, four payments confirmed, and six whose bags share only some pieces. They failed first on Medusa's provider.
- What Medusa's provider does already went red on broken copies: a wait for each lock, a wait a second too long, other words for a held lock, a lock not renewed, a job that hears of its last lock alone, and an owner that loses the locks it had.
- The three cases of Pay's first fix stay and pass. No old case changes.

## Considered options

- Medusa's provider as it is. Rejected: the numbers above.
- Pay's hold alone, all or none, as it was fixed first. Rejected: Medusa's own steps still block each other.
- Pay's hold alone, in turn. Rejected: a hold that has the first piece and wants the second meets a Medusa step that has the second and wants the first. Two shoppers are enough for that.
- All or none for every caller. Rejected: Medusa renews a lock only inside its own `execute`, so the store would have to renew them itself.
- A patch to Medusa's package. Rejected: every upgrade would need it again.
- A longer life for settle's two locks. Rejected: a shopper whose payment met a backend that died would wait as much longer.
- Time for Medusa to undo a making that is given up. Rejected: Razorpay's event has mostly recorded the payment on the order by then, and Medusa would send it back.

## Consequences

- This replaces ADR 0164's words that the locks use `locking-redis` itself. ADR 0137 stands: the inventory locks are sorted again, as it says, and now for every caller.
- Every process that takes the store's locks has to take them through this provider. The backend and the scripts read one config, so they do.
- A shopper whose bag waits for a busy piece holds the pieces before it, for 5 seconds at most.
- A shopper can be told "Someone is paying for the last one" while one is free. An order that is being made counts its pieces twice for a moment, as its hold and as its reservation (ADR 0137), so with four pieces in stock the last of four buyers at once can be refused. The sums aren't new, but buyers who wait in turn meet them more: in 10 of 30 rounds, one of four cash buyers who had waited 1.5 seconds for another's hold, where none was before. Without that wait it was 0 of 30. A cure is a change of its own.
- A lock's name is a key in Redis for as long as the lock is held, and Medusa writes it into the log when it can't renew the lock. So the lock that the account routes take for an email has the email's SHA-256 in its name, as the limits on tries do (ADR 0091), and no longer the address. The owner asked for it on 22 December 2026. The other locks are named by ids, or by what they are for. The hash has no secret, so someone who can read Redis can still check an address they guess.
- An upgrade of Medusa runs the cases above. If Medusa's provider takes several locks in order one day, this one can go.
- No package is added.
