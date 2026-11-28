---
status: accepted
---

# The shared package measures its coverage with V8

On 26 November 2026 the owner chose the old repo's four quality dimensions, and coverage is one of them: a test runs every function of `packages/shared`. Both apps lean on that package, so a function with no test is a rule that nothing checks. From lesson 34, `vitest run --coverage` measures it, and `vitest.config.ts` stops the run below `functions: 100`, as the old repo's config does.

Vitest measures coverage through a provider package. `@vitest/coverage-v8` 5.1.1 is a devDependency of `@artisankatha/shared` alone, and its version is Vitest's, since it names `vitest` 5.1.1 as its peer. It adds 11 packages to the lockfile, none with an install script. The HTML report goes to `packages/shared/coverage/`, which git ignores.

## Considered options

- V8, chosen. Node's own engine counts what runs, so the code isn't rewritten first, and the old repo uses it.
- Istanbul (`@vitest/coverage-istanbul`). It rewrites the code to count it, and the old repo doesn't use it.
- Lines and branches at 100 too. The owner's bar names functions only. On 28 November 2026 lines and branches were at 100 anyway, so a later lesson can raise them without a change of code.

## Consequences

- A new function in `packages/shared` comes with a test in the same pull request, or the check fails.
- The storefront and the backend measure no coverage yet.
