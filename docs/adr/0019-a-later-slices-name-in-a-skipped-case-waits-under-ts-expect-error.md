---
status: accepted
---

# A later slice's name in a skipped case waits under @ts-expect-error

ADR 0011 brings an old test file whole and skips each case for a later slice. A skip stops the case from running, but TypeScript still reads it. In the old `lib/env.test.ts`, four lines of skipped cases read values that arrive with later slices, such as `env.server.release` for slice 79. `next build` type-checks the test files, so the check would fail on a case that never runs.

Such a line gets a comment on the line above it: `// @ts-expect-error slice 79: the server values have no release yet`. TypeScript then accepts the line. Once slice 79 adds `release`, the line has no error left, and TypeScript fails on the comment itself: "Unused '@ts-expect-error' directive". The lesson that builds the slice removes both the skip and the comment.

This extends ADR 0011. No shopper or operator sees it, so it was decided in lesson 28 without asking the owner.

## Considered options

- Change the old line, or delete it. The case would no longer be the old repo's, and ADR 0011 allows that only when the case pins how the old code was built.
- Leave test files out of the type check. A type error in a running test would then go unseen.
- Give the module the later slice's values now, as `undefined`. The module would carry names that nothing reads.

## Consequences

- A search for `slice 79:` finds the skips and the comments of one slice.
- `scripts/check-skips.mjs` counts skips. It doesn't count these comments, and it doesn't check their wording.
- The same rule serves the backend's old test in lesson 29, where an import names parts of later slices.
