---
status: accepted
---

# The shared package has no side effects, so a page loads only what it imports

Lesson 35 gave the checkout form its first import from `@artisankatha/shared`: the id `RAZORPAY`. The form is a Client Component, so its code goes to the shopper's browser. The package has one entry, `src/index.ts`, which names every module of the package. A bundler has to keep each module that an entry names, in case loading it does something, so the form's script grew from 3,257 to 4,665 bytes. The extra bytes were the list of Indian states, the paise check and the cash rule, and the form calls none of them.

`"sideEffects": false` in the package's `package.json` tells the bundler that loading a module of the package only defines its names. The bundler then drops each module whose names a page doesn't use, and the form's script is 3,257 bytes again. The old repo's package says the same. Measured on 28 November 2026 with `next build` (Turbopack, Next.js 16.4.6).

## Considered options

- `"sideEffects": false`, chosen. One line in the package that knows its own code. webpack's tree-shaking guide documents the field. Turbopack's docs don't name it, but its source reads it, and the bytes above are Turbopack's.
- `experimental.optimizePackageImports` in `next.config.ts`, which the `vercel-react-best-practices` skill recommends for a file that re-exports many modules. Measured: the form's script stayed at 4,665 bytes.
- An entry for each module in `exports`, such as `@artisankatha/shared/payment`. Each import then names its module, and each new module needs a line in `exports` and in both apps' imports.

## Consequences

- A module of the package may not do anything on load that other code counts on, such as setting a global. On 28 November 2026 no module did: each one defines constants, functions and types.
- A page that uses one name of a module still loads the whole module. So the cash rule is in `cod.ts` and the two ids are in `payment.ts`. With both in one module, the form's script was 3,431 bytes, because `CASH_LIMIT = paise(500_000)` runs on load and brought the paise check along.
- The backend and Vitest don't bundle the package, so nothing changes for them.
