---
status: accepted
---

# A refund that the bank failed waits for the operator, and an order's refunds go at normal speed

## The speed of a refund

Razorpay sends a refund at one of two speeds. `normal` takes the banks' 5 to 7 working days, and has no fee of its own. `optimum` is there at once where the shopper's bank can, for a second fee (ADR 0195), and takes as long as `normal` where it can't. Until now every refund asked for `optimum`. On 25 December 2026 the owner decided which one needs it.

- **A payment that made no order goes back at `optimum`**, as before. Its shopper paid, has nothing for it, and may want to pay for the same pieces now (ADR 0195). The refund is the attempt's own (ADR 0138), also when the operator makes it again with `refund-attempt`.
- **So does one that Medusa gives back because its order couldn't be made.** Medusa asks for that refund itself, through the same call as an order's, whether the shopper's confirm or Razorpay's event was making the order.
- **Every refund of an order goes at `normal`**: from Admin's Refund, from Cancel order, after a return, and one that is sent again. Nobody needs the haste that the store would pay for.
- **`normal` is what a refund gets when nothing is said** (`refundOnce`, `modules/razorpay/payments.ts`). So a new way to refund an order costs no fee by accident, and whoever gives back a payment that made no order asks for `optimum` by name.
- **How Medusa's own is told from an order's.** Medusa gives the provider the payment's data, the amount and the refund's id. The refund's row is written by then, with a note that Medusa's workflow puts on this kind alone. So the provider reads the row, once for each refund, before it asks Razorpay.
- A refund that Razorpay holds already under its receipt is taken as it is, at the speed it was made with.
- **An order's two emails about a refund say "within 5 to 7 working days"** and no longer "often sooner": the one of a refund, and the one of a cancelled order. The email of a payment that made no order keeps "often sooner".

### Tests

- `refund-speed.spec.ts`, on the booted backend: an order's refund from Refund, sent again, after a return and from Cancel order, and Medusa's own by the shopper's confirm and by Razorpay's event. Each failed first. An upgrade that changes Medusa's note fails the last two.
- `service.unit.spec.ts` has the speed by the row's note.
- Tried on 25 December 2026 in Razorpay's Test Mode, and read back from Razorpay. A Refund and a Cancel order of an order that was paid had asked for `normal`. A payment whose bag had changed, and one whose order the database refused, had asked for `optimum`. Test Mode sent all of them at normal speed, so an instant one was not seen.
- Admin's Refund on a payment that made no order answers 404, as Medusa's own does, so no such refund goes at `normal`.
- Old cases that change: the two that had a refund of an order at `optimum` (`service.unit.spec.ts` and `razorpay.spec.ts`), the snapshots of the two emails, and the sentence that `credit-note.spec.ts` quotes.

### Considered options

- `optimum` for a cancelled order too. Rejected: the owner chose `normal` for every refund of an order.
- Ask whether the payment's collection has an order, in place of the note. Rejected: the provider lives in Medusa's payment module, which knows no orders, and an order takes over the payments of an earlier try of its bag (ADR 0168).
- Leave Medusa's own refund at `normal`. Rejected: its shopper is the one that the speed is for.

### Consequences

- An order's refund reaches the shopper days later than it could have. The page and the emails promised 5 to 7 working days before, and still do.
- An operator who writes Medusa's very note on a refund gets `optimum` for it. It costs the store the fee of that one.
- This narrows ADR 0138's speed to payments that made no order, and adds an order's to ADR 0195's "The speed of a payment that goes back".
- No package is added, and no migration.
