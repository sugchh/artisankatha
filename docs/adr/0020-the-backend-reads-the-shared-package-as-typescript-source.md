---
status: accepted
---

# The backend reads the shared package as TypeScript source

ADR 0003 gave `packages/shared` no build and left open how the backend would read it. The backend's settings module, from lesson 29, is the first backend code that needs it: it imports `APP_ENVS`, `appEnvViolation` and `isPublicHttpsUrl`.

The package's `package.json` said `"type": "module"`. That made each of its `.ts` files an ES module, and the backend is CommonJS. TypeScript refused the import (TS1479), and Medusa's CLI, which loads TypeScript through ts-node, stopped with `ERR_REQUIRE_ESM`. The line is gone. The backend names the package as a dependency, `"*"`, as the storefront does, and reads its source like a file of its own. The owner chose this on 27 November 2026.

## Considered options

- Compile the package with `tsc` into CommonJS in `dist`, and point the backend at that folder. No new package, but every check, test and `npm run dev` of the backend would wait for the build, and `exports` would need two conditions.
- Compile it with tsup, as the old repo does, into ES module and CommonJS files. A new dependency, and the same wait.
- Copy the three rules into the backend. Each rule would then live in two places.

## Consequences

- Tried on 27 November 2026 on a copy of `main`: the backend's typecheck, Jest, `medusa db:migrate`, `medusa build` and `medusa start` all read the source, and the storefront's build and the 174 tests of the storefront and the shared package still passed.
- Node.js treats every file of `packages/shared` as CommonJS now. The storefront and Vitest compile the files themselves, so nothing changed there. Shared code may not use `import.meta` or a top-level `await`.
- Medusa's CLI registers ts-node whenever ts-node is installed, so `medusa start` could read TypeScript. Plain Node.js can't: Node 24 strips types only outside `node_modules`, and only with full file extensions in imports. Round 4's Docker image must compile the package or keep ts-node.
- This replaces the last consequence of ADR 0003.
