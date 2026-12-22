<!-- One change in one pull request: about 100 changed lines, and about 300 for one whole
slice, without the lockfile. Keep every heading, and write "None" under one that doesn't apply. -->

## Summary

<!-- The smallest picture that makes the point: a tree, a sketch of the diff, or a few lines of
pseudocode. Then one sentence on why. End with "Closes #n" or "Part of #n". -->

## Evidence

- **Before:** <!-- what failed, or what was missing -->
  **After:** <!-- the test that passes now, or what you saw when you ran it -->

## Merge Danger

**Door:** <!-- two-way if a revert undoes it, one-way if it changes data or something outside the repo -->

**Blast Radius:** <!-- what a mistake here could touch -->

## The bar

- [ ] `npm run check`, `npm run test:integration`, `npm run test:e2e`, `npm run test:lhci` and `npm run test:images` pass on this branch.
- [ ] A test came before the code, and I watched it fail: for code that already worked, on a deliberately broken copy of it.
- [ ] No skipped test without its slice's number, and no number in `CONSTRAINTS.md` lowered.
- [ ] `/security-review` ran on this branch, and every finding is fixed or has an Issue.
- [ ] Anything new that a shopper sees, any new dependency and any architecture decision has an ADR.
