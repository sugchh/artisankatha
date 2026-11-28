---
status: accepted
---

# A paise amount is a whole number that a number holds exactly

`packages/shared/src/money.ts` makes every `Paise`, and since lesson 2 its check has refused a number that isn't a safe integer. A JavaScript number holds every whole number up to 2^53 − 1 exactly, which is ₹9,00,71,99,25,47,409.91. Past it, two amounts one paisa apart can be the same number.

The old repo's check is `Number.isInteger`, which lets those numbers through. One case of its `money.test.ts` pins that: `toPaise(1.5e21)` must give 150000000000000000000000 paise. ADR 0011 lets an old case change when it pins how the old code was built, and this ADR says so. From lesson 34 the case expects a `RangeError`, and every other case of the file stays as the old repo wrote it.

## Considered options

- Refuse past 2^53 − 1, chosen. `paise()` throws a `TypeError` for a number that isn't whole and a `RangeError` for one too large, so the two faults read apart.
- `Number.isInteger`, as the old repo. On 28 November 2026 the security pass of lesson 34 found that `toPaise("90071992547409.93")` comes out one paisa off, and `formatINR(toPaise(1.5e21))` prints `₹1.,5e,+21.04`.
- `BigInt` for every amount. Exact at any size, but Medusa's amounts, Razorpay's and the pages' are numbers, so every caller would convert.

## Consequences

- No amount of the store comes near the limit, so nothing a shopper sees changes.
- An amount that would round instead stops the request with a `RangeError`. A Razorpay amount or a refund that someone else sends gets a schema with its own ceiling first, in the slice that brings it.
