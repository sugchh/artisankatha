---
status: accepted
---

# An old test for a later slice comes in skipped, with the slice's number

From round 2 on, a slice is done when the old store's test files for it pass here. An old file often holds cases for parts this store doesn't have yet: the old `cod.test.ts` tests the ₹5,000 limit, which is built, and a switch in the business record, which is slice 26. Such a file comes in whole. A case for a later slice is skipped, and its name starts with that slice's number: `it.skip("slice 26: is refused while the business record turns cash on delivery off", …)`. No other skip is allowed, and no test is marked `only`. The owner chose this on 26 November 2026.

A case from the old store changes only when it pins how the old code was built and not what the store does. An ADR names each such case.

## Considered options

- Leave the cases out, and list them here. The file would come in trimmed, and the list would go stale with the first change in the old store.
- `it.todo` with the name alone. The name stays, and the body has to be copied again later.
- Bring every case and let the check fail. A check that is always red tells nobody when something new breaks.

## Consequences

- `scripts/check-skips.mjs` reads every test file under `apps` and `packages`. It fails the check for a skip without a slice and for `only`, and prints how many cases wait.
- The lesson that builds a slice takes the skip off its cases. A search for `slice 26:` finds them.
- The guard reads text, not code. It misses `skipIf`, `xit` and a test inside a comment, and it can't tell that a slice is already built. An Issue keeps these.
- `CONSTRAINTS.md` counts the waiting cases. The count is 0 when round 4 ends.
